import { Injectable, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { PlanGuardService } from '../common/plan-guard.service';
import { canManage } from '../common/roles';
import * as crypto from 'crypto';

// Max workspaces per plan
const WORKSPACE_LIMITS: Record<string, number> = {
  FREE:        1,
  STARTER:     3,
  GROWTH:      10,
  AGENCY_PRO:  100,
  ENTERPRISE:  999,
};

const PLAN_RANK: Record<string, number> = {
  FREE: 0, STARTER: 1, GROWTH: 2, AGENCY_PRO: 3, ENTERPRISE: 4,
};

function getHighestPlan(workspaces: { subscription?: { plan?: string } | null }[]): string {
  let best = 'FREE';
  for (const w of workspaces) {
    const plan = w.subscription?.plan || 'FREE';
    if ((PLAN_RANK[plan] ?? 0) > (PLAN_RANK[best] ?? 0)) best = plan;
  }
  return best;
}

@Injectable()
export class WorkspaceService {
  constructor(
    private prisma: PrismaService,
    private email: EmailService,
    private planGuard: PlanGuardService,
  ) {}

  async listWorkspaces(userId: string) {
    // All workspaces user owns
    const owned = await this.prisma.workspace.findMany({
      where: { ownerId: userId },
      include: { subscription: true },
    });

    // All workspaces user is an explicit member of (but doesn't own)
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: { include: { subscription: true } },
      },
    });

    const ownedResult = owned.map(w => ({
      id: w.id,
      name: w.name,
      slug: w.slug,
      logo: w.logo ?? null,
      plan: w.subscription?.plan || 'FREE',
      isOwner: true,
      role: 'OWNER' as const,
    }));

    const memberResult = memberships
      .filter(m => m.workspace.ownerId !== userId)
      .map(m => ({
        id: m.workspace.id,
        name: m.workspace.name,
        slug: m.workspace.slug,
        logo: m.workspace.logo ?? null,
        plan: m.workspace.subscription?.plan || 'FREE',
        isOwner: false,
        role: m.role as 'ADMIN' | 'EDITOR' | 'VIEWER',
      }));

    return [...ownedResult, ...memberResult];
  }

  async createWorkspace(userId: string, name: string) {
    // Get user's owned workspaces to check plan limit
    const ownedWorkspaces = await this.prisma.workspace.findMany({
      where: { ownerId: userId },
      include: { subscription: true },
    });

    // Lifetime (AppSumo) workspaces are sold one per code: they neither count toward the
    // owner's workspace limit nor lend their plan to workspaces created by hand.
    const regularOwned = ownedWorkspaces.filter((w) => (w.subscription as any)?.provider !== 'appsumo');

    // Use the HIGHEST plan across the owner's regular workspaces — not an arbitrary "first" one
    const primaryPlan = getHighestPlan(regularOwned);
    const limit = WORKSPACE_LIMITS[primaryPlan] ?? 1;

    if (regularOwned.length >= limit) {
      throw new ForbiddenException(
        `Your ${primaryPlan} plan allows up to ${limit} workspace${limit === 1 ? '' : 's'}. Upgrade to create more.`
      );
    }

    const slug = name
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .substring(0, 50);

    // Ensure slug is unique
    const existing = await this.prisma.workspace.findUnique({ where: { slug } });
    const finalSlug = existing ? `${slug}-${Date.now()}` : slug;

    // New workspaces inherit the owner's highest existing plan — not a fresh FREE tier
    const inheritedPlan = getHighestPlan(regularOwned);

    const workspace = await this.prisma.workspace.create({
      data: {
        name,
        slug: finalSlug,
        ownerId: userId,
        members: {
          create: { userId, role: 'OWNER' as any },
        },
        subscription: {
          create: {
            plan: inheritedPlan as any,
            status: 'ACTIVE',
          },
        },
      },
    });

    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      plan: 'FREE',
      isOwner: true,
    };
  }

  async inviteMember(workspaceId: string, inviteEmail: string, role: string, inviterId: string) {
    // Check inviter is owner
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { members: true },
    });
    if (!workspace) throw new BadRequestException('Workspace not found');
    if (workspace.ownerId !== inviterId) throw new ForbiddenException('Only workspace owner can invite members');
    if (!['ADMIN', 'EDITOR', 'VIEWER'].includes(role)) {
      throw new BadRequestException('Role must be ADMIN, EDITOR or VIEWER');
    }

    // Check plan limits
    await this.planGuard.checkTeamMemberLimit(workspaceId);
    
    // Check if user already exists
    const existingUser = await this.prisma.user.findUnique({ where: { email: inviteEmail } });
    
    // Check if already a member
    if (existingUser) {
      const alreadyMember = workspace.members.find(m => m.userId === existingUser.id);
      if (alreadyMember) throw new BadRequestException('User is already a member');
    }

    // Generate invite token
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    // Store invite
    await this.prisma.workspaceInvite.create({
      data: {
        workspaceId,
        email: inviteEmail,
        role: role as any,
        token,
        expiresAt,
        invitedById: inviterId,
      },
    });

    // Send invite email
    const inviter = await this.prisma.user.findUnique({ where: { id: inviterId } });
    const acceptUrl = `${process.env.FRONTEND_URL}/invite/accept?token=${token}`;
    
    await this.email.sendInviteEmail(inviteEmail, inviter?.name || 'Someone', workspace.name, acceptUrl);

    return { success: true, message: `Invite sent to ${inviteEmail}` };
  }

  async acceptInvite(token: string) {
    const invite = await this.prisma.workspaceInvite.findUnique({ where: { token } });
    if (!invite) throw new BadRequestException('Invalid invite token');
    if (invite.expiresAt < new Date()) throw new BadRequestException('Invite has expired');
    if (invite.acceptedAt) throw new BadRequestException('Invite already accepted');

    // Check if user exists
    const user = await this.prisma.user.findUnique({ where: { email: invite.email } });
    if (!user) {
      // Return info so frontend can redirect to register
      return { 
        needsRegistration: true, 
        email: invite.email, 
        workspaceId: invite.workspaceId,
        token 
      };
    }

    // Add user to workspace
    await this.prisma.workspaceMember.create({
      data: {
        workspaceId: invite.workspaceId,
        userId: user.id,
        role: invite.role,
      },
    });

    // Mark invite as accepted
    await this.prisma.workspaceInvite.update({
      where: { token },
      data: { acceptedAt: new Date() },
    });

    const workspace = await this.prisma.workspace.findUnique({ where: { id: invite.workspaceId } });
    return { success: true, workspaceId: invite.workspaceId, workspaceName: workspace?.name };
  }

  async getMembers(workspaceId: string, viewerRole?: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    if (!workspace) throw new BadRequestException('Workspace not found');

    const owner = { ...workspace.owner, role: 'OWNER', isOwner: true };
    const members = workspace.members.map(m => ({ ...m.user, role: m.role, isOwner: false, memberId: m.id }));
    
    // Get pending invites
    const pendingInvites = await this.prisma.workspaceInvite.findMany({
      where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
    });
    const pending = pendingInvites.map(i => ({
      id: i.id, name: i.email.split('@')[0], email: i.email,
      role: i.role, isOwner: false, isPending: true, inviteToken: canManage(viewerRole) ? i.token : undefined,
    }));
    
    return [owner, ...members, ...pending];
  }

  async renameWorkspace(workspaceId: string, newName: string, requesterId: string) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new BadRequestException('Workspace not found');
    if (workspace.ownerId !== requesterId) {
      throw new ForbiddenException('Only the workspace owner can rename it');
    }
    if (!newName?.trim()) throw new BadRequestException('Workspace name is required');

    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { name: newName.trim() },
    });
  }

  // Brand logo shown to clients on the approval page. Agency Pro (and the trial) only; removing is always allowed.
  async setLogo(workspaceId: string, logo: string | null, requesterId: string) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new BadRequestException('Workspace not found');
    if (workspace.ownerId !== requesterId) {
      throw new ForbiddenException('Only the workspace owner can change the brand logo');
    }
    if (logo === null) {
      return this.prisma.workspace.update({ where: { id: workspaceId }, data: { logo: null } });
    }
    await this.planGuard.checkFeatureAccess(workspaceId, 'whiteLabel');
    let url: URL;
    try {
      url = new URL(logo);
    } catch {
      throw new BadRequestException('Invalid logo URL');
    }
    const base = process.env.SUPABASE_URL;
    if (url.protocol !== 'https:' || (base && !logo.startsWith(`${base}/storage/v1/object/public/`))) {
      throw new BadRequestException('Logo must be an image uploaded through eWork Social');
    }
    return this.prisma.workspace.update({ where: { id: workspaceId }, data: { logo } });
  }

  async deleteWorkspace(workspaceId: string, requesterId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { subscription: true },
    });
    if (!workspace) throw new BadRequestException('Workspace not found');
    if (workspace.ownerId !== requesterId) {
      throw new ForbiddenException('Only the workspace owner can delete it');
    }

    // Prevent deleting your last remaining workspace
    const ownedCount = await this.prisma.workspace.count({ where: { ownerId: requesterId } });
    if (ownedCount <= 1) {
      throw new ForbiddenException('You cannot delete your only workspace. Create another one first, or contact support to close your account.');
    }

    // Block deletion of a workspace with an active paid subscription —
    // require cancellation first so billing doesn't silently break
    if (workspace.subscription && workspace.subscription.status === 'ACTIVE' && workspace.subscription.plan !== 'FREE') {
      throw new ForbiddenException('This workspace has an active paid subscription. Please cancel or downgrade it before deleting.');
    }

    await this.prisma.workspace.delete({ where: { id: workspaceId } });
    return { success: true, message: 'Workspace deleted successfully' };
  }

  async removeMember(workspaceId: string, userId: string, requesterId: string) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (workspace?.ownerId !== requesterId) throw new ForbiddenException('Only owner can remove members');
    if (userId === requesterId) throw new BadRequestException('Cannot remove yourself');

    await this.prisma.workspaceMember.deleteMany({
      where: { workspaceId, userId },
    });
    return { success: true };
  }
}
