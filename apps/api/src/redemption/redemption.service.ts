import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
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
    if (sub?.provider === 'appsumo') {
      throw new BadRequestException('This workspace already has an AppSumo plan. Create another workspace to redeem another code.');
    }
    if (sub && sub.status === 'ACTIVE' && sub.plan !== 'FREE') {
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
}
