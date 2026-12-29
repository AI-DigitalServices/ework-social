import { BadRequestException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePostDto } from './dto/create-post.dto';
import { PlanGuardService } from '../common/plan-guard.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SocialService } from '../social/social.service';
import { PostHogService } from '../analytics/posthog.service';
import { TwitterPollerService } from '../twitter/twitter-poller.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { assertWriterRole, writeChecksEnabled } from '../common/roles';

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    private prisma: PrismaService,
    private planGuard: PlanGuardService,
    private notifications: NotificationsService,
    private socialService: SocialService,
    private posthog: PostHogService,
    private twitterService: TwitterPollerService,
    private webhooks: WebhooksService,
  ) {}

  /** Working posts by default; `archived` returns only the archive. */
  async getPosts(workspaceId: string, archived = false) {
    return this.prisma.post.findMany({
      where: { workspaceId, archivedAt: archived ? { not: null } : null },
      include: { socialAccount: true, client: true, approval: { select: { status: true, clientName: true } } },
      orderBy: archived ? { archivedAt: 'desc' } : { createdAt: 'desc' },
    });
  }

  /**
   * Hide posts from the working lists without losing them. A scheduled post is
   * unscheduled first, so nothing hidden can go out. Posts waiting for a client's
   * answer are skipped. `role` is the role verified for this workspaceId.
   */
  async archivePosts(workspaceId: string, rawIds: unknown, role: string) {
    const ids = await this.assertBulkWrite(workspaceId, rawIds, role);
    const now = new Date();
    const mine = { id: { in: ids }, workspaceId, archivedAt: null };
    const [unscheduled, rest] = await this.prisma.$transaction([
      this.prisma.post.updateMany({
        where: { ...mine, status: 'SCHEDULED' },
        data: { status: 'DRAFT', scheduledAt: null, archivedAt: now },
      }),
      this.prisma.post.updateMany({
        where: { ...mine, status: { in: ['DRAFT', 'FAILED', 'PUBLISHED'] } },
        data: { archivedAt: now },
      }),
    ]);
    const archived = unscheduled.count + rest.count;
    return { archived, unscheduled: unscheduled.count, skipped: ids.length - archived };
  }

  /** Bring archived posts back. They return as they were; a cancelled schedule is not put back. */
  async unarchivePosts(workspaceId: string, rawIds: unknown, role: string) {
    const ids = await this.assertBulkWrite(workspaceId, rawIds, role);
    const res = await this.prisma.post.updateMany({
      where: { id: { in: ids }, workspaceId, archivedAt: { not: null } },
      data: { archivedAt: null },
    });
    return { restored: res.count };
  }

  private async assertBulkWrite(workspaceId: string, rawIds: unknown, role: string): Promise<string[]> {
    assertWriterRole(role);
    if (!workspaceId) throw new BadRequestException('workspaceId is required.');
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.some((x) => typeof x !== 'string' || !x)) {
      throw new BadRequestException('Choose at least one post.');
    }
    const ids = [...new Set(rawIds as string[])];
    if (ids.length > 200) throw new BadRequestException('Choose up to 200 posts at a time.');
    await this.planGuard.assertCanWrite(workspaceId);
    return ids;
  }

  private assertNotArchived(post: { archivedAt?: Date | null }) {
    if (post.archivedAt) throw new BadRequestException('This post is archived. Restore it first.');
  }

  /**
   * Tenant-isolation guard for record-by-id routes that don't carry a
   * workspaceId. Confirms the post exists AND belongs to a workspace the
   * caller is a member of — otherwise throws NotFound (not Forbidden, so we
   * don't reveal that the record exists at all).
   */
  private async assertPostAccess(postId: string, userId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, workspaceId: true },
    });
    if (!post) throw new NotFoundException('Post not found');

    const member = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId: post.workspaceId, userId },
      select: { id: true },
    });
    if (member) return post;

    // Owner fallback — legacy workspaces may have no membership row, and the
    // owner must never be locked out of their own posts.
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: post.workspaceId },
      select: { ownerId: true },
    });
    if (workspace?.ownerId === userId) return post;

    throw new NotFoundException('Post not found');
  }

  /**
   * Record-by-id WRITES (update, delete, retry, publish-now). The caller must be a
   * member (or the legacy owner) with a writing role, and the workspace must not
   * be read-only. Unknown or foreign posts look identical (404). Returns the post
   * row so callers can check its status without another query.
   */
  private async assertPostWriteAccess(postId: string, userId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, workspaceId: true, status: true, archivedAt: true },
    });
    if (!post) throw new NotFoundException('Post not found');

    const member = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId: post.workspaceId, userId },
      select: { role: true },
    });
    let role: string | null = member ? String(member.role) : null;
    if (!role) {
      const workspace = await this.prisma.workspace.findUnique({
        where: { id: post.workspaceId },
        select: { ownerId: true },
      });
      if (workspace?.ownerId === userId) role = 'OWNER'; // legacy workspaces may lack a membership row
    }
    if (!role) throw new NotFoundException('Post not found');

    if (writeChecksEnabled()) {
      assertWriterRole(role);
      await this.planGuard.assertCanWrite(post.workspaceId);
    }
    return post;
  }

  /** `role` is the verified workspace role when called from HTTP; internal callers (e.g. the AI agent) omit it. */
  async createPost(dto: CreatePostDto, role?: string) {
    if (role !== undefined && writeChecksEnabled()) assertWriterRole(role);
    // Plan gating — check post limit before creating (this also refuses read-only workspaces)
    await this.planGuard.checkPostLimit(dto.workspaceId);

    const post = await this.prisma.post.create({
      data: {
        workspaceId: dto.workspaceId,
        socialAccountId: dto.socialAccountId,
        content: dto.content,
        mediaUrls: dto.mediaUrls || [],
        scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
        clientId: dto.clientId || null,
        status: dto.status as any,
      },
      include: { socialAccount: true, client: true },
    });

    this.posthog.capture(
      dto.workspaceId,
      dto.status === 'SCHEDULED' ? 'post_scheduled' : 'post_created',
      { platform: post.socialAccount?.platform, status: dto.status }
    );

    return post;
  }

  async updatePost(id: string, dto: Partial<CreatePostDto>, userId: string) {
    this.assertNotArchived(await this.assertPostWriteAccess(id, userId));
    return this.prisma.post.update({
      where: { id },
      data: {
        content: dto.content,
        mediaUrls: dto.mediaUrls,
        scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : undefined,
        status: dto.status as any,
      },
      include: { socialAccount: true, client: true },
    });
  }

  async deletePost(id: string, userId: string) {
    await this.assertPostWriteAccess(id, userId);
    return this.prisma.post.delete({ where: { id } });
  }

  async getAccounts(workspaceId: string) {
    return this.prisma.socialAccount.findMany({
      where: { workspaceId, isActive: true },
    });
  }

  // Runs every 2 minutes — processes due scheduled posts
  @Cron('*/2 * * * *')
  async processScheduledPosts() {
    this.logger.log('Cron tick — checking scheduled posts...');
    const now = new Date();
    const duePosts = await this.prisma.post.findMany({
      where: {
        status: 'SCHEDULED',
        archivedAt: null,
        scheduledAt: { lte: now },
        workspace: {
          subscription: {
            OR: [
              // Active paid plan
              { status: 'ACTIVE', plan: { not: 'FREE' } },
              // Trial still active — trialEndsAt is in the future
              { status: 'TRIALING', trialEndsAt: { gt: now } },
            ],
          },
        },
      },
      include: {
        socialAccount: true,
        workspace: { include: { members: true } },
      },
      take: 50,
    });

    if (duePosts.length === 0) return;
    this.logger.log(`Processing ${duePosts.length} scheduled posts...`);

    // A post whose slot passed long ago almost always means the workspace was
    // inactive (lapsed trial, failed payment) and has just been reactivated.
    // Publishing a days-old post now is worse than not publishing it — it
    // dumps stale content onto a client's feed in one burst. Surface it for a
    // human instead.
    const STALE_AFTER_MS = 6 * 60 * 60 * 1000; // 6 hours

    for (const post of duePosts) {
      try {
        if (post.scheduledAt && now.getTime() - post.scheduledAt.getTime() > STALE_AFTER_MS) {
          await this.prisma.post.update({
            where: { id: post.id },
            data: {
              status: 'DRAFT',
              errorMessage:
                'Missed its scheduled time while the workspace was inactive. Review and reschedule.',
            },
          });
          this.logger.warn(`Post ${post.id} was stale (${post.scheduledAt.toISOString()}) — moved to DRAFT.`);
          continue;
        }

        // Actually publish to platform
        const platform = post.socialAccount?.platform;
        if (platform === 'LINKEDIN') {
          await this.socialService.publishToLinkedIn(post.id);
        } else if (platform === 'INSTAGRAM') {
          await this.socialService.publishToInstagram(post.id);
        } else if (platform === 'FACEBOOK') {
          await this.socialService.publishToFacebook(post.id);
        } else if (platform === 'BLUESKY') {
          await this.socialService.publishToBluesky(post.id);
        } else if (platform === 'THREADS') {
          await this.socialService.publishToThreads(post.id);
        } else if (platform === 'TIKTOK') {
          await this.socialService.publishToTikTok(post.id);
        } else if (platform === 'YOUTUBE') {
          await this.socialService.publishToYouTube(post.id);
        } else if (platform === 'GOOGLE_BUSINESS') {
          await this.socialService.publishToGoogleBusiness(post.id);
        } else if (platform === 'TWITTER') {
          await this.twitterService.publishTweet(post.id);
        } else {
          // No publisher for this platform — mark FAILED rather than falsely
          // reporting success (this previously marked PUBLISHED without posting).
          const message = `Publishing to ${platform ?? 'this platform'} is not supported yet.`;
          await this.prisma.post.update({
            where: { id: post.id },
            data: { status: 'FAILED', errorMessage: message },
          });
          throw new Error(message);
        }

        await this.prisma.post.updateMany({
          where: { id: post.id, status: 'PUBLISHED', publishedAt: null },
          data: { publishedAt: new Date() },
        });

        // Notify workspace owner
        const ownerId = post.workspace?.ownerId;
        if (ownerId) {
          await this.notifications.createNotification(
            ownerId,
            'post_published',
            '✅ Post published successfully',
            `Your post on ${post.socialAccount?.platform || 'social media'} was published.`,
            '/dashboard/scheduler'
          );
        }
        this.logger.log(`Post ${post.id} published successfully`);
        // Outbound webhook — "post.published"
        this.webhooks.dispatch(post.workspaceId, 'post.published', {
          postId: post.id,
          platform: post.socialAccount?.platform,
          content: post.content,
          publishedAt: new Date().toISOString(),
        }).catch(() => {});
      } catch (err) {
        this.logger.error(`Failed to publish post ${post.id}`, err);
        const failMessage = (err as any)?.response?.data?.message ?? (err as Error)?.message ?? 'Unknown publish error';
        // Mark as failed
        await this.prisma.post.update({
          where: { id: post.id },
          data: {
            status: 'FAILED',
            errorMessage: failMessage,
          },
        });
        // Outbound webhook — "post.failed"
        this.webhooks.dispatch(post.workspaceId, 'post.failed', {
          postId: post.id,
          platform: post.socialAccount?.platform,
          error: failMessage,
        }).catch(() => {});
        // Notify owner of failure
        const ownerId = post.workspace?.ownerId;
        if (ownerId) {
          await this.notifications.createNotification(
            ownerId,
            'post_failed',
            '❌ Post failed to publish',
            `A scheduled post on ${post.socialAccount?.platform || 'social media'} failed. Please check and retry.`,
            '/dashboard/scheduler'
          );
        }
      }
    }
  }

  async retryPost(postId: string, userId: string) {
    const current = await this.assertPostWriteAccess(postId, userId);
    this.assertNotArchived(current);
    if (current.status !== 'FAILED') {
      throw new BadRequestException('Only failed posts can be retried.');
    }
    return this.prisma.post.update({
      where: { id: postId },
      data: { status: 'SCHEDULED' },
    });
  }


  async publishNow(postId: string, userId: string) {
    this.assertNotArchived(await this.assertPostWriteAccess(postId, userId));
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post) throw new Error('Post not found');
    // Never bypass client approval, and never publish the same post twice.
    if (post.status === 'PENDING_APPROVAL') {
      throw new BadRequestException('This post is waiting for client approval and cannot be published yet.');
    }
    if (post.status === 'PUBLISHED') {
      throw new BadRequestException('This post is already published.');
    }
    const platform = post.socialAccount?.platform;
    const run = (): Promise<any> | null => {
      if (platform === 'INSTAGRAM') return this.socialService.publishToInstagram(postId);
      if (platform === 'FACEBOOK')  return this.socialService.publishToFacebook(postId);
      if (platform === 'LINKEDIN')  return this.socialService.publishToLinkedIn(postId);
      if (platform === 'THREADS')   return this.socialService.publishToThreads(postId);
      if (platform === 'BLUESKY')   return this.socialService.publishToBluesky(postId);
      if (platform === 'TIKTOK')    return this.socialService.publishToTikTok(postId);
      if (platform === 'YOUTUBE')   return this.socialService.publishToYouTube(postId);
      if (platform === 'GOOGLE_BUSINESS') return this.socialService.publishToGoogleBusiness(postId);
      if (platform === 'TWITTER')   return this.twitterService.publishTweet(postId);
      return null;
    };
    const pending = run();
    if (pending) return this.stampPublished(postId, pending);

    // No publisher implemented for this platform (e.g. Twitter/X posting).
    // Previously this silently marked the post PUBLISHED without sending it
    // anywhere — the UI reported success while nothing reached the platform.
    // Fail loudly instead so the user is never misled.
    const message = `Publishing to ${platform ?? 'this platform'} is not supported yet.`;
    await this.prisma.post.update({
      where: { id: postId },
      data: { status: 'FAILED', errorMessage: message },
    });
    throw new Error(message);
  }

  /** After a publish succeeds, record when it went out (the publishers only set the status). */
  private async stampPublished(postId: string, publishing: Promise<any>) {
    const result = await publishing;
    await this.prisma.post.updateMany({
      where: { id: postId, status: 'PUBLISHED', publishedAt: null },
      data: { publishedAt: new Date() },
    });
    return result;
  }

  async getStats(workspaceId: string) {
    const [total, scheduled, published, failed, drafts] = await Promise.all([
      this.prisma.post.count({ where: { workspaceId } }),
      this.prisma.post.count({ where: { workspaceId, status: 'SCHEDULED' } }),
      this.prisma.post.count({ where: { workspaceId, status: 'PUBLISHED' } }),
      this.prisma.post.count({ where: { workspaceId, status: 'FAILED' } }),
      this.prisma.post.count({ where: { workspaceId, status: 'DRAFT' } }),
    ]);
    return { total, scheduled, published, failed, drafts };
  }

}