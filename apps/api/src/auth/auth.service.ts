import { uniqueWorkspaceSlug } from './workspace-slug.util';
import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PostHogService } from '../analytics/posthog.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import * as bcrypt from 'bcryptjs';
import axios from 'axios';
import { storageAuthHeaders } from '../assets/media-upload.util';
import * as crypto from 'crypto';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private email: EmailService,
    private notifications: NotificationsService,
    private posthog: PostHogService,
  ) {}

  async register(dto: RegisterDto & { referralCode?: string; inviteToken?: string }) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existing) throw new ConflictException('Email already in use');

    const hashed = await bcrypt.hash(dto.password, 12);
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpiry = new Date(Date.now() + 48 * 60 * 60 * 1000);

    // ── Invite-flow registration ─────────────────────────────────────────────
    // When registering via a workspace invite the user should NOT get their own
    // workspace — they are joining someone else's workspace as a member.
    if (dto.inviteToken) {
      const invite = await this.prisma.workspaceInvite.findUnique({
        where: { token: dto.inviteToken },
        include: { workspace: { include: { subscription: true } } },
      });

      // If the invite is valid, create the user without a personal workspace
      // and immediately accept the invite in the same flow.
      if (invite && invite.expiresAt >= new Date() && !invite.acceptedAt) {
        const user = await this.prisma.user.create({
          data: {
            name: dto.name,
            email: dto.email,
            password: hashed,
            verificationToken,
            verificationExpiry,
            // No ownedWorkspaces block — client has no personal workspace
          },
        });

        // Accept the invite: create the WorkspaceMember row
        await this.prisma.workspaceMember.create({
          data: {
            workspaceId: invite.workspaceId,
            userId: user.id,
            role: invite.role,
          },
        });

        // Mark invite as accepted
        await this.prisma.workspaceInvite.update({
          where: { token: dto.inviteToken },
          data: { acceptedAt: new Date() },
        });

        try {
          await this.email.sendVerificationEmail(user.email, user.name, verificationToken);
        } catch (err) {
          console.error('Failed to send verification email (invite flow):', err);
        }

        this.posthog.capture(invite.workspaceId, 'client_invite_registered', {
          workspaceId: invite.workspaceId,
          role: invite.role,
        });

        const tokens = await this.generateTokens(user.id, user.email);
        return {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            isVerified: user.isVerified,
          },
          // Return the invited workspace — this becomes the client's active workspace
          workspace: {
            id: invite.workspace.id,
            name: invite.workspace.name,
            slug: invite.workspace.slug,
            plan: invite.workspace.subscription?.plan || 'FREE',
            isOwner: false,
            role: invite.role, // VIEWER / EDITOR / ADMIN — drives client-side nav
          },
          ...tokens,
        };
      }
      // Invalid / expired invite token — fall through to normal registration below
    }

    // ── Normal (agency) registration ─────────────────────────────────────────
    // Two businesses can share a name: pick a free address instead of failing.
    const slug = await uniqueWorkspaceSlug(this.prisma, dto.workspaceName);

    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        password: hashed,
        verificationToken,
        verificationExpiry,
        ownedWorkspaces: {
          create: {
            name: dto.workspaceName,
            slug,
            members: {
              create: {
                role: 'OWNER',
                user: { connect: { email: dto.email } },
              },
            },
            subscription: {
              create: {
                plan: 'FREE',
                status: 'TRIALING',
                trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
              },
            },
          },
        },
      },
      include: { ownedWorkspaces: true },
    });

    try {
      await this.email.sendVerificationEmail(user.email, user.name, verificationToken);
    } catch (err) {
      console.error('Failed to send verification email:', err);
    }

    this.posthog.capture(user.ownedWorkspaces[0].id, 'user_signed_up', {
      hasReferral: !!dto.referralCode,
    });

    const tokens = await this.generateTokens(user.id, user.email);
    const ownWs = user.ownedWorkspaces[0];
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isVerified: user.isVerified,
      },
      // Tag as owner so the dashboard shows the full agency nav immediately —
      // the raw workspace row has no isOwner/role, which defaulted new signups
      // to the limited VIEWER (client) view.
      workspace: {
        id: ownWs.id,
        name: ownWs.name,
        slug: ownWs.slug,
        plan: 'FREE',
        isOwner: true,
        role: 'OWNER',
      },
      ...tokens,
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: {
        ownedWorkspaces: {
          include: { subscription: true },
        },
      },
    });

    if (!user || !user.password)
      throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const tokens = await this.generateTokens(user.id, user.email);
    const ownWs = user.ownedWorkspaces[0];
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isVerified: user.isVerified,
      },
      // Tag as owner so the full agency nav shows immediately (raw row lacks role).
      workspace: ownWs
        ? {
            id: ownWs.id,
            name: ownWs.name,
            slug: ownWs.slug,
            plan: ownWs.subscription?.plan || 'FREE',
            isOwner: true,
            role: 'OWNER',
          }
        : null,
      ...tokens,
    };
  }

  async verifyEmail(token: string) {
    const user = await this.prisma.user.findUnique({
      where: { verificationToken: token },
    });

    if (!user) throw new BadRequestException('Invalid verification token');

    if (user.verificationExpiry && user.verificationExpiry < new Date()) {
      throw new BadRequestException('Verification link has expired. Please request a new one.');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationToken: null,
        verificationExpiry: null,
      },
    });

    try {
      await this.email.sendWelcomeEmail(user.email, user.name);
    } catch (err) {
      console.error('Failed to send welcome email:', err);
    }

    return { message: 'Email verified successfully' };
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.isVerified) throw new BadRequestException('Email already verified');

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpiry = new Date(Date.now() + 48 * 60 * 60 * 1000);

    await this.prisma.user.update({
      where: { id: userId },
      data: { verificationToken, verificationExpiry },
    });

    await this.email.sendVerificationEmail(user.email, user.name, verificationToken);
    return { message: 'Verification email sent' };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { ownedWorkspaces: true },
    });

    if (!user) throw new NotFoundException('User not found');

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      isVerified: user.isVerified,
      workspace: user.ownedWorkspaces[0],
    };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return { message: 'If that email exists, a reset link has been sent.' };

    // Per-account cooldown: at most one reset email per 5 minutes. A token is
    // issued with a 1-hour expiry, so if the current token still has more than
    // 55 minutes left it was issued < 5 minutes ago — skip re-sending. This
    // prevents email-bombing a single address within the global IP throttle.
    if (user.resetTokenExpiry) {
      const msLeft = user.resetTokenExpiry.getTime() - Date.now();
      const issuedWithinCooldown = msLeft > 55 * 60 * 1000;
      if (issuedWithinCooldown) {
        return { message: 'If that email exists, a reset link has been sent.' };
      }
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetToken, resetTokenExpiry },
    });
    try {
      await this.email.sendPasswordResetEmail(user.email, user.name, resetToken);
    } catch (err) {
      console.error('Failed to send reset email:', err);
    }
    return { message: 'If that email exists, a reset link has been sent.' };
  }

  async resetPassword(token: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { resetToken: token } });
    if (!user) throw new BadRequestException('Invalid or expired reset token.');
    if (user.resetTokenExpiry && user.resetTokenExpiry < new Date()) {
      throw new BadRequestException('Reset link has expired. Please request a new one.');
    }
    const hashed = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({
      where: { id: user.id },
      // Bump tokenVersion so any sessions opened with the old password are revoked
      data: {
        password: hashed,
        resetToken: null,
        resetTokenExpiry: null,
        tokenVersion: { increment: 1 },
      },
    });
    return { message: 'Password reset successfully. You can now log in.' };
  }

  async updateProfile(userId: string, rawName: unknown) {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name) throw new BadRequestException('Please enter your name.');
    if (name.length > 100) throw new BadRequestException('Name must be 100 characters or fewer.');
    return this.prisma.user.update({ where: { id: userId }, data: { name }, select: { id: true, name: true } });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      throw new BadRequestException('Enter your current password and a new one.');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestException('User not found.');
    if (!user.password) {
      throw new BadRequestException('This account signs in with Google and has no password yet. Use "Forgot password" on the sign-in page to set one.');
    }

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) throw new BadRequestException('Current password is incorrect.');

    if (newPassword.length < 8) throw new BadRequestException('New password must be at least 8 characters.');

    const hashed = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({ where: { id: userId }, data: { password: hashed } });
    return { message: 'Password updated successfully.' };
  }

  async deleteAccount(userId: string) {
    // Find all workspaces owned by user
    const workspaces = await this.prisma.workspace.findMany({
      where: { ownerId: userId },
      select: { id: true },
    });
    const workspaceIds = workspaces.map((w) => w.id);
    const inWs = { workspaceId: { in: workspaceIds } };
    const ofClients = { client: { workspaceId: { in: workspaceIds } } };

    // All-or-nothing: run every delete in a single transaction so a mid-way
    // failure can't leave the account half-deleted (matters for GDPR erasure).
    // Order matters: rows that point at others go first, parents last.
    await this.prisma.$transaction([
      // What other people's rows hold against this person is cleared, not deleted
      this.prisma.user.updateMany({ where: { referredById: userId }, data: { referredById: null } }),
      this.prisma.client.updateMany({ where: { assignedToId: userId }, data: { assignedToId: null } }),
      this.prisma.inboxMessage.updateMany({ where: { assignedToId: userId }, data: { assignedToId: null } }),
      this.prisma.activity.updateMany({ where: { userId }, data: { userId: null } }),
      this.prisma.workspaceInvite.deleteMany({ where: { invitedById: userId } }),
      this.prisma.workspaceMember.deleteMany({ where: { userId } }),
      // Everything inside the workspaces they own
      this.prisma.campaignTask.deleteMany({ where: { campaign: inWs } }),
      this.prisma.postApproval.deleteMany({ where: inWs }),
      this.prisma.agentRun.deleteMany({ where: inWs }),
      this.prisma.asset.deleteMany({ where: inWs }),
      this.prisma.inboxMessage.deleteMany({ where: inWs }),
      this.prisma.post.deleteMany({ where: inWs }),
      this.prisma.campaign.deleteMany({ where: inWs }),
      this.prisma.note.deleteMany({ where: ofClients }),
      this.prisma.task.deleteMany({ where: ofClients }),
      this.prisma.activity.deleteMany({ where: ofClients }),
      this.prisma.client.deleteMany({ where: inWs }),
      this.prisma.socialAccount.deleteMany({ where: inWs }),
      this.prisma.subscription.deleteMany({ where: inWs }),
      this.prisma.aiUsage.deleteMany({ where: inWs }),
      this.prisma.automationRule.deleteMany({ where: inWs }),
      this.prisma.autoResponderRule.deleteMany({ where: inWs }),
      this.prisma.postIdea.deleteMany({ where: inWs }),
      this.prisma.workspaceInvite.deleteMany({ where: inWs }),
      this.prisma.workspaceMemory.deleteMany({ where: inWs }),
      this.prisma.workspaceWebhook.deleteMany({ where: inWs }),
      this.prisma.workspaceMember.deleteMany({ where: inWs }),
      this.prisma.workspace.deleteMany({ where: { ownerId: userId } }),
      // The person
      this.prisma.notification.deleteMany({ where: { userId } }),
      this.prisma.mobileDevice.deleteMany({ where: { userId } }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);

    // Their uploaded photos and videos. Best effort: the account is already gone, so this never fails the request.
    void this.purgeMedia(workspaceIds).catch(() => undefined);

    return { message: 'Account deleted successfully' };
  }

  /** Removes everything stored under each workspace's folder in media storage. */
  private async purgeMedia(workspaceIds: string[]): Promise<void> {
    const base = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!base || !key || workspaceIds.length === 0) return;
    const bucket = process.env.SUPABASE_BUCKET || 'media';
    const headers = { ...storageAuthHeaders(key), 'Content-Type': 'application/json' };
    for (const wid of workspaceIds) {
      try {
        for (let page = 0; page < 50; page++) {
          const list = await axios.post(
            `${base}/storage/v1/object/list/${bucket}`,
            { prefix: wid, limit: 1000 },
            { headers, timeout: 15000 },
          );
          const names: string[] = (Array.isArray(list.data) ? list.data : []).map((o: any) => o?.name).filter(Boolean);
          if (names.length === 0) break;
          await axios.delete(`${base}/storage/v1/object/${bucket}`, {
            headers,
            data: { prefixes: names.map((n) => `${wid}/${n}`) },
            timeout: 15000,
          });
        }
      } catch {
        // storage is cleaned up on a later pass if this one fails
      }
    }
  }

  async generateTokens(userId: string, email: string, tokenVersion?: number) {
    // The refresh token carries the user's current tokenVersion. Bumping the
    // stored tokenVersion (on logout, password change, or reset) instantly
    // invalidates every refresh token issued before the bump.
    let version = tokenVersion;
    if (version === undefined) {
      const u = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { tokenVersion: true },
      });
      version = u?.tokenVersion ?? 0;
    }

    const payload = { sub: userId, email };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload, { expiresIn: '15m' }),
      this.jwt.signAsync(
        { ...payload, tokenType: 'refresh', tokenVersion: version },
        { expiresIn: '30d' },
      ),
    ]);
    return { accessToken, refreshToken };
  }

  /** Public alias used by the Google OAuth callback controller */
  generateTokensPublic = this.generateTokens.bind(this);

  /** Returns the user's primary (first owned) workspace with subscription — used in OAuth callback */
  async getPrimaryWorkspace(userId: string) {
    return this.prisma.workspace.findFirst({
      where: { ownerId: userId },
      include: { subscription: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  async refreshAccessToken(refreshToken: string) {
    try {
      const payload = await this.jwt.verifyAsync(refreshToken);
      if (payload.tokenType !== 'refresh') {
        throw new UnauthorizedException('Invalid refresh token');
      }
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
      });
      if (!user) throw new UnauthorizedException('User not found');

      // Reject tokens issued before the user's tokenVersion was bumped
      // (logout-everywhere, password change/reset). Older tokens carrying
      // no tokenVersion are treated as version 0.
      if ((payload.tokenVersion ?? 0) !== user.tokenVersion) {
        throw new UnauthorizedException('Refresh token has been revoked');
      }

      const newAccessToken = await this.jwt.signAsync(
        { sub: user.id, email: user.email },
        { expiresIn: '15m' },
      );
      return { accessToken: newAccessToken };
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  /**
   * Invalidate every refresh token for a user by bumping their tokenVersion.
   * Used for logout-everywhere and after credential changes.
   */
  async revokeAllSessions(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    return { message: 'All sessions revoked' };
  }
}
