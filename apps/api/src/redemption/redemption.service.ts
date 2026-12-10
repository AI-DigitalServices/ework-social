import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { getPlanDisplayName } from '../common/plan-limits';

/** Codes are compared case-insensitively and ignoring dashes and spaces. */
export function normalizeCode(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashCode(raw: string): string {
  return createHash('sha256').update(normalizeCode(raw)).digest('hex');
}

// Simple brute-force guard: 8 wrong codes per user per 15 minutes.
const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60 * 1000;

/** One code = one lifetime workspace. Most lifetime workspaces a single account can hold. */
export const MAX_LIFETIME_WORKSPACES = 3;

/**
 * Redeems a lifetime-deal code (AppSumo) for a workspace.
 * The code unlocks the plan stored on the code row (Growth) with provider 'appsumo'.
 * Agent runs on the platform key stay small for these workspaces (see ai-usage.service.ts);
 * heavier AI use runs on the customer's own Claude key.
 */
@Injectable()
export class RedemptionService {
  private readonly logger = new Logger(RedemptionService.name);
  private failures = new Map<string, { count: number; resetAt: number }>();

  constructor(private prisma: PrismaService) {}

  private assertNotLockedOut(userId: string) {
    const f = this.failures.get(userId);
    if (f && f.resetAt > Date.now() && f.count >= MAX_FAILURES) {
      throw new BadRequestException('Too many wrong codes. Please wait a few minutes and try again.');
    }
  }

  private registerFailure(userId: string) {
    const now = Date.now();
    const f = this.failures.get(userId);
    if (!f || f.resetAt <= now) this.failures.set(userId, { count: 1, resetAt: now + WINDOW_MS });
    else f.count += 1;
  }

  async redeem(workspaceId: string, userId: string, rawCode: string) {
    this.assertNotLockedOut(userId);

    const normalized = normalizeCode(rawCode);
    if (normalized.length < 12 || normalized.length > 64) {
      this.registerFailure(userId);
      throw new BadRequestException('Please enter your full redemption code.');
    }

    const sub = await this.prisma.subscription.findFirst({ where: { workspaceId } });
    const alreadyLifetime = sub?.provider === 'appsumo';
    if (!alreadyLifetime && sub && sub.status === 'ACTIVE' && sub.plan !== 'FREE') {
      throw new BadRequestException(
        'This workspace already has an active paid subscription. Cancel it first, or redeem your code on a new workspace.',
      );
    }

    const row = await this.prisma.redemptionCode.findUnique({ where: { codeHash: hashCode(rawCode) } });
    if (!row) {
      this.registerFailure(userId);
      throw new BadRequestException('That code is not valid. Check it and try again.');
    }
    if (row.redeemedAt) {
      throw new BadRequestException('That code has already been redeemed.');
    }

    // This workspace already holds a lifetime plan: the code unlocks a NEW lifetime workspace.
    if (alreadyLifetime) return this.redeemIntoNewWorkspace(workspaceId, userId, row);

    await this.prisma.$transaction(async (tx) => {
      // Claim the code atomically so two people can never redeem the same one.
      const claimed = await tx.redemptionCode.updateMany({
        where: { id: row.id, redeemedAt: null },
        data: { redeemedAt: new Date(), redeemedByUserId: userId, redeemedWorkspaceId: workspaceId },
      });
      if (claimed.count !== 1) throw new BadRequestException('That code has already been redeemed.');

      await tx.subscription.upsert({
        where: { workspaceId },
        update: { plan: row.plan, status: 'ACTIVE', provider: 'appsumo', billingInterval: 'LIFETIME', trialEndsAt: null },
        create: { workspaceId, plan: row.plan, status: 'ACTIVE', provider: 'appsumo', billingInterval: 'LIFETIME' },
      });
    });

    this.logger.log(`Redemption: workspace ${workspaceId} redeemed a ${row.source} code for ${row.plan}.`);
    return { ok: true, plan: row.plan, planDisplay: getPlanDisplayName(row.plan) };
  }

  /**
   * One code = one lifetime workspace. Owner only, capped per account. The code is
   * claimed and the workspace created in one transaction, so a failure leaves neither.
   */
  private async redeemIntoNewWorkspace(
    fromWorkspaceId: string,
    userId: string,
    row: { id: string; plan: any; source?: string },
  ) {
    const from = await this.prisma.workspace.findUnique({ where: { id: fromWorkspaceId }, select: { ownerId: true } });
    if (!from || from.ownerId !== userId) {
      throw new BadRequestException('Only the workspace owner can add another lifetime workspace with a new code.');
    }

    const lifetimeCount = await this.prisma.workspace.count({
      where: { ownerId: userId, subscription: { is: { provider: 'appsumo' } } },
    });
    if (lifetimeCount >= MAX_LIFETIME_WORKSPACES) {
      throw new BadRequestException(`One account can hold up to ${MAX_LIFETIME_WORKSPACES} lifetime workspaces.`);
    }

    const name = `Lifetime workspace ${lifetimeCount + 1}`;
    const slug = `ws-${randomBytes(5).toString('hex')}`;

    const workspace = await this.prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({
        data: {
          name,
          slug,
          ownerId: userId,
          members: { create: { userId, role: 'OWNER' as any } },
          subscription: { create: { plan: row.plan, status: 'ACTIVE', provider: 'appsumo', billingInterval: 'LIFETIME' } },
        },
        select: { id: true, name: true, slug: true },
      });
      const claimed = await tx.redemptionCode.updateMany({
        where: { id: row.id, redeemedAt: null },
        data: { redeemedAt: new Date(), redeemedByUserId: userId, redeemedWorkspaceId: ws.id },
      });
      if (claimed.count !== 1) throw new BadRequestException('That code has already been redeemed.');
      return ws;
    });

    this.logger.log(`Redemption: user ${userId} redeemed a code into new lifetime workspace ${workspace.id} (${lifetimeCount + 1} of ${MAX_LIFETIME_WORKSPACES}).`);
    return {
      ok: true,
      plan: row.plan,
      planDisplay: getPlanDisplayName(row.plan),
      workspace: { ...workspace, plan: row.plan },
    };
  }
}
