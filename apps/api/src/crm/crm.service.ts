import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AutomationService } from './automation.service';
import { CreateClientDto } from './dto/create-client.dto';
import { CreateNoteDto } from './dto/create-note.dto';
import { CreateTaskDto } from './dto/create-task.dto';
import { PostHogService } from '../analytics/posthog.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { PlanGuardService } from '../common/plan-guard.service';
import { assertWriterRole, writeChecksEnabled } from '../common/roles';
import { resolveWorkspaceRole } from '../common/workspace-role.util';
import type { WebhookEvent } from '../webhooks/webhook-events';

@Injectable()
export class CrmService {
  constructor(
    private prisma: PrismaService,
    private automation: AutomationService,
    private posthog: PostHogService,
    private webhooks: WebhooksService,
    private planGuard: PlanGuardService,
  ) {}

  /** Fire-and-forget outbound webhook. Never blocks or breaks the CRM action. */
  private emit(workspaceId: string, event: WebhookEvent, data: Record<string, any>) {
    try {
      this.webhooks.dispatch(workspaceId, event, data).catch(() => {});
    } catch {
      /* a webhook problem must never touch the CRM path */
    }
  }

  async getClients(
    workspaceId: string,
    filters?: { stage?: string; source?: string; assignedToId?: string },
  ) {
    const where: any = { workspaceId };
    if (filters?.stage) where.stage = filters.stage;
    if (filters?.source) where.source = filters.source;
    if (filters?.assignedToId) where.assignedToId = filters.assignedToId;

    return this.prisma.client.findMany({
      where,
      include: {
        notes: { orderBy: { createdAt: 'desc' }, take: 1 },
        tasks: { where: { isDone: false } },
        assignedTo: { select: { id: true, name: true, avatar: true } },
        _count: { select: { notes: true, tasks: true, posts: true, activities: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  /**
   * Tenant-isolation guard for CRM record-by-id routes that don't carry a
   * workspaceId. Confirms the client belongs to a workspace the caller is a
   * member of — otherwise throws NotFound (so record existence isn't revealed).
   */
  private async assertClientAccess(clientId: string, userId: string) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { workspaceId: true },
    });
    if (!client) throw new NotFoundException('Client not found');

    const member = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId: client.workspaceId, userId },
      select: { id: true, role: true },
    });
    if (member) return { workspaceId: client.workspaceId, role: member.role as string };

    // Owner fallback — legacy workspaces may have no membership row, and the
    // owner must never be locked out of their own CRM records.
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: client.workspaceId },
      select: { ownerId: true },
    });
    if (workspace?.ownerId === userId) return { workspaceId: client.workspaceId, role: 'OWNER' };

    throw new NotFoundException('Client not found');
  }

  /**
   * assertClientAccess + write rules: the caller must be a writer (owner, admin or
   * editor) in the CONTACT's workspace, and that workspace must not be read-only.
   * The role comes from the contact's workspace, never from the request body.
   */
  private async assertClientWriteAccess(clientId: string, userId: string) {
    const access = await this.assertClientAccess(clientId, userId);
    if (writeChecksEnabled()) {
      assertWriterRole(access.role);
      await this.planGuard.assertCanWrite(access.workspaceId);
    }
    return access;
  }

  async getClient(id: string, userId: string) {
    await this.assertClientAccess(id, userId);
    const client = await this.prisma.client.findUnique({
      where: { id },
      include: {
        notes: { orderBy: { createdAt: 'desc' } },
        tasks: { orderBy: { createdAt: 'desc' } },
        assignedTo: { select: { id: true, name: true, avatar: true } },
        activities: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { user: { select: { id: true, name: true, avatar: true } } },
        },
        posts: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { socialAccount: { select: { platform: true, accountName: true } } },
        },
        _count: { select: { posts: true } },
      },
    });
    if (!client) throw new NotFoundException('Client not found');

    // Only return social accounts that have posts created for this specific client
    const platformPostCounts = await this.prisma.post.groupBy({
      by: ['socialAccountId'],
      where: { clientId: id },
      _count: { id: true },
    });

    // No posts for this client yet — return empty array (no irrelevant accounts shown)
    if (platformPostCounts.length === 0) {
      return { ...client, socialAccounts: [] };
    }

    const accountIds = platformPostCounts.map((p) => p.socialAccountId);
    const socialAccounts = await this.prisma.socialAccount.findMany({
      where: { id: { in: accountIds }, isActive: true },
      select: { id: true, platform: true, accountName: true, accountId: true },
      orderBy: { createdAt: 'asc' },
    });

    const countMap = Object.fromEntries(
      platformPostCounts.map((p) => [p.socialAccountId, p._count.id]),
    );

    return {
      ...client,
      socialAccounts: socialAccounts.map((acc) => ({
        ...acc,
        postCount: countMap[acc.id] ?? 0,
      })),
    };
  }

  async createClient(dto: CreateClientDto) {
    const client = await this.prisma.client.create({
      data: {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        company: dto.company,
        tags: dto.tags || [],
        stage: (dto.stage as any) || 'LEAD',
        source: (dto.source as any) || 'MANUAL',
        dealValue: dto.dealValue,
        nextFollowUpAt: dto.nextFollowUpAt ? new Date(dto.nextFollowUpAt) : null,
        assignedToId: dto.assignedToId || null,
        workspaceId: dto.workspaceId,
      },
    });

    await this.prisma.activity.create({
      data: {
        clientId: client.id,
        type: 'CREATED',
        description: 'Contact created manually',
        metadata: { source: 'MANUAL' },
      },
    });

    this.posthog.capture(dto.workspaceId, 'client_created', { source: dto.source || 'MANUAL' });

    // Outbound webhook — "lead.created"
    this.webhooks.dispatch(dto.workspaceId, 'lead.created', {
      clientId: client.id,
      name: client.name,
      email: client.email,
      company: client.company,
      stage: client.stage,
      source: client.source,
    }).catch(() => {});

    return client;
  }

  async updateClient(
    id: string,
    updates: {
      name?: string;
      email?: string | null;
      phone?: string | null;
      company?: string | null;
      tags?: string[];
      dealValue?: number | null;
      nextFollowUpAt?: string | null;
      assignedToId?: string | null;
      socialProfiles?: Record<string, string | null>;
      userId: string;
    },
  ) {
    await this.assertClientWriteAccess(id, updates.userId);
    const existing = await this.prisma.client.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Client not found');

    const data: any = {};
    // A blank value clears the field (stored as NULL) instead of being ignored.
    const blank = (v: unknown): string | null => (typeof v === 'string' ? v.trim() || null : null);
    if (updates.name !== undefined) {
      const n = typeof updates.name === 'string' ? updates.name.trim() : '';
      if (!n) throw new BadRequestException('Name cannot be empty.');
      data.name = n.slice(0, 200);
    }
    if (updates.email !== undefined) {
      const e = blank(updates.email);
      if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new BadRequestException('Enter a valid email address.');
      data.email = e ? e.toLowerCase().slice(0, 254) : null;
    }
    if (updates.phone !== undefined) data.phone = blank(updates.phone)?.slice(0, 50) ?? null;
    if (updates.company !== undefined) data.company = blank(updates.company)?.slice(0, 200) ?? null;
    if (updates.tags !== undefined) {
      data.tags = Array.isArray(updates.tags)
        ? Array.from(
            new Set(
              updates.tags
                .filter((t): t is string => typeof t === 'string')
                .map((t) => t.trim().slice(0, 60))
                .filter(Boolean),
            ),
          ).slice(0, 30)
        : [];
    }
    if (updates.dealValue !== undefined) data.dealValue = updates.dealValue;
    if (updates.nextFollowUpAt !== undefined)
      data.nextFollowUpAt = updates.nextFollowUpAt ? new Date(updates.nextFollowUpAt) : null;
    if ('assignedToId' in updates) data.assignedToId = updates.assignedToId;

    // Website and social links live in the socialProfiles JSON. Merge them in (never replace the whole
    // object) so data from the Instagram enrichment is kept. A blank value removes that link.
    if (updates.socialProfiles && typeof updates.socialProfiles === 'object' && !Array.isArray(updates.socialProfiles)) {
      const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
      const current: Record<string, any> = isObj(existing.socialProfiles) ? { ...existing.socialProfiles } : {};
      for (const key of ['website', 'instagram', 'facebook', 'twitter', 'linkedin', 'youtube']) {
        if (!(key in updates.socialProfiles)) continue;
        const v = blank(updates.socialProfiles[key])?.slice(0, 300) ?? null;
        if (key === 'instagram') {
          const handle = v ? v.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '') : '';
          if (handle) current.instagram = { ...(isObj(current.instagram) ? current.instagram : {}), username: handle };
          else delete current.instagram;
        } else if (v) current[key] = v;
        else delete current[key];
      }
      data.socialProfiles = current;
    }

    const updated = await this.prisma.client.update({ where: { id }, data });

    if (updates.dealValue !== undefined && updates.dealValue !== existing.dealValue) {
      await this.prisma.activity.create({
        data: {
          clientId: id,
          userId: updates.userId,
          type: 'DEAL_UPDATED',
          description: `Deal value updated to ${(updates.dealValue ?? 0).toLocaleString()}`,
          metadata: { previous: existing.dealValue, current: updates.dealValue },
        },
      });
    }

    if ('assignedToId' in updates && updates.assignedToId !== existing.assignedToId) {
      await this.prisma.activity.create({
        data: {
          clientId: id,
          userId: updates.userId,
          type: 'ASSIGNED',
          description: updates.assignedToId
            ? 'Contact assigned to a team member'
            : 'Contact unassigned',
          metadata: { assignedToId: updates.assignedToId },
        },
      });
    }

    const changedFields = Object.keys(data);
    if (changedFields.length > 0) {
      this.emit(updated.workspaceId, 'client.updated', {
        clientId: id,
        name: updated.name,
        email: updated.email,
        company: updated.company,
        stage: updated.stage,
        dealValue: updated.dealValue,
        tags: updated.tags,
        assignedToId: updated.assignedToId,
        changedFields,
        previous: { dealValue: existing.dealValue, assignedToId: existing.assignedToId },
      });
    }

    return updated;
  }

  async updateStage(id: string, stage: string, userId: string) {
    await this.assertClientWriteAccess(id, userId);
    const existing = await this.prisma.client.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Client not found');

    const client = await this.prisma.client.update({
      where: { id },
      data: { stage: stage as any, lastContactedAt: new Date() },
    });

    await this.prisma.activity.create({
      data: {
        clientId: id,
        userId,
        type: 'STAGE_CHANGED',
        description: `Stage moved from ${existing.stage} to ${stage}`,
        metadata: { from: existing.stage, to: stage },
      },
    });

    if (existing.stage !== stage) {
      this.emit(client.workspaceId, 'client.stage_changed', {
        clientId: id,
        name: client.name,
        email: client.email,
        company: client.company,
        dealValue: client.dealValue,
        from: existing.stage,
        to: stage,
      });
    }

    try {
      await this.automation.triggerStageAutomation(client.workspaceId, id, stage);
    } catch (err) {
      console.error('Automation trigger failed:', err);
    }
    return client;
  }

  async deleteClient(id: string, userId: string) {
    await this.assertClientWriteAccess(id, userId);
    const existing = await this.prisma.client.findUnique({ where: { id } });
    // Notes and tasks have no ON DELETE CASCADE, so they are removed first, in the same transaction.
    const [, , deleted] = await this.prisma.$transaction([
      this.prisma.note.deleteMany({ where: { clientId: id } }),
      this.prisma.task.deleteMany({ where: { clientId: id } }),
      this.prisma.client.delete({ where: { id } }),
    ]);
    if (existing) {
      this.emit(existing.workspaceId, 'client.deleted', {
        clientId: id,
        name: existing.name,
        email: existing.email,
        company: existing.company,
        stage: existing.stage,
      });
    }
    return deleted;
  }

  /** Delete several contacts at once (e.g. clearing spam). Every id must belong to workspaceId. */
  async deleteClients(workspaceId: string, ids: unknown, userId: string) {
    if (!workspaceId || typeof workspaceId !== 'string') throw new BadRequestException('workspaceId is required.');
    if (!Array.isArray(ids)) throw new BadRequestException('Choose at least one contact.');
    const unique = Array.from(new Set(ids.filter((i): i is string => typeof i === 'string' && i.length > 0)));
    if (unique.length === 0) throw new BadRequestException('Choose at least one contact.');
    if (unique.length > 200) throw new BadRequestException('You can delete up to 200 contacts at a time.');

    const found = await this.prisma.client.findMany({
      where: { id: { in: unique }, workspaceId },
      select: { id: true, name: true, email: true, company: true, stage: true },
    });
    if (found.length === 0) return { deleted: 0 };

    // All contacts are in one workspace, so one writer-role / read-only check covers them all.
    await this.assertClientWriteAccess(found[0].id, userId);
    const foundIds = found.map((f) => f.id);
    // Notes and tasks have no ON DELETE CASCADE, so they are removed first, in the same transaction.
    await this.prisma.$transaction([
      this.prisma.note.deleteMany({ where: { clientId: { in: foundIds } } }),
      this.prisma.task.deleteMany({ where: { clientId: { in: foundIds } } }),
      this.prisma.client.deleteMany({ where: { id: { in: foundIds }, workspaceId } }),
    ]);
    for (const f of found) {
      this.emit(workspaceId, 'client.deleted', {
        clientId: f.id, name: f.name, email: f.email, company: f.company, stage: f.stage,
      });
    }
    return { deleted: found.length };
  }

  async addNote(dto: CreateNoteDto & { userId: string }) {
    await this.assertClientWriteAccess(dto.clientId, dto.userId);
    const note = await this.prisma.note.create({
      data: { content: dto.content, clientId: dto.clientId },
    });

    await this.prisma.activity.create({
      data: {
        clientId: dto.clientId,
        userId: dto.userId,
        type: 'NOTE_ADDED',
        description: `Note: "${dto.content.substring(0, 80)}${dto.content.length > 80 ? '…' : ''}"`,
      },
    });

    const owner = await this.prisma.client.findUnique({
      where: { id: dto.clientId },
      select: { workspaceId: true, name: true },
    });
    if (owner) {
      this.emit(owner.workspaceId, 'note.added', {
        clientId: dto.clientId,
        clientName: owner.name,
        noteId: note.id,
        content: note.content,
      });
    }

    return note;
  }

  async addTask(dto: CreateTaskDto & { userId: string }) {
    await this.assertClientWriteAccess(dto.clientId, dto.userId);
    const task = await this.prisma.task.create({
      data: {
        title: dto.title,
        clientId: dto.clientId,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      },
    });

    await this.prisma.activity.create({
      data: {
        clientId: dto.clientId,
        userId: dto.userId,
        type: 'TASK_CREATED',
        description: `Task created: "${dto.title}"`,
        metadata: { dueDate: dto.dueDate },
      },
    });

    const owner = await this.prisma.client.findUnique({
      where: { id: dto.clientId },
      select: { workspaceId: true, name: true },
    });
    if (owner) {
      this.emit(owner.workspaceId, 'task.created', {
        clientId: dto.clientId,
        clientName: owner.name,
        taskId: task.id,
        title: task.title,
        dueDate: task.dueDate,
      });
    }

    return task;
  }

  async toggleTask(id: string, userId: string) {
    const task = await this.prisma.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundException('Task not found');
    await this.assertClientWriteAccess(task.clientId, userId);
    const updated = await this.prisma.task.update({
      where: { id },
      data: { isDone: !task.isDone },
    });

    if (updated.isDone) {
      await this.prisma.activity.create({
        data: {
          clientId: task.clientId,
          userId,
          type: 'TASK_COMPLETED',
          description: `Task completed: "${task.title}"`,
        },
      });
    }

    if (updated.isDone) {
      const owner = await this.prisma.client.findUnique({
        where: { id: task.clientId },
        select: { workspaceId: true, name: true },
      });
      if (owner) {
        this.emit(owner.workspaceId, 'task.completed', {
          clientId: task.clientId,
          clientName: owner.name,
          taskId: task.id,
          title: task.title,
        });
      }
    }

    return updated;
  }

  async getActivityLog(clientId: string, userId: string) {
    await this.assertClientAccess(clientId, userId);
    return this.prisma.activity.findMany({
      where: { clientId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { user: { select: { id: true, name: true, avatar: true } } },
    });
  }

  async getPipelineStats(workspaceId: string) {
    const stages = ['LEAD', 'CONTACTED', 'PROPOSAL', 'ACTIVE', 'DORMANT'];
    const [counts, dealValueByStage] = await Promise.all([
      Promise.all(
        stages.map(async (stage) => ({
          stage,
          count: await this.prisma.client.count({
            where: { workspaceId, stage: stage as any },
          }),
        })),
      ),
      this.prisma.client.groupBy({
        by: ['stage'],
        where: { workspaceId, dealValue: { not: null } },
        _sum: { dealValue: true },
      }),
    ]);

    const dealMap = Object.fromEntries(
      dealValueByStage.map((d) => [d.stage, d._sum.dealValue ?? 0]),
    );

    return counts.map((c) => ({ ...c, dealValue: dealMap[c.stage] ?? 0 }));
  }

  async exportClients(workspaceId: string): Promise<string> {
    const clients = await this.prisma.client.findMany({
      where: { workspaceId },
      include: { assignedTo: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const headers = [
      'Name', 'Email', 'Phone', 'Company', 'Stage', 'Source',
      'Deal Value', 'Tags', 'Assigned To', 'Created',
    ];
    const rows = clients.map((c) =>
      [
        c.name,
        c.email ?? '',
        c.phone ?? '',
        c.company ?? '',
        c.stage,
        c.source,
        c.dealValue?.toString() ?? '',
        c.tags.join('; '),
        c.assignedTo?.name ?? '',
        c.createdAt.toISOString(),
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(','),
    );

    return [headers.join(','), ...rows].join('\n');
  }
}
