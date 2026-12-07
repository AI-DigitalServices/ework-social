import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { PrismaService } from '../prisma/prisma.service';
import { isValidToltCustomerId, toUsdCents } from './tolt.util';

const TOLT_TRANSACTIONS_URL = 'https://platform.tolt.com/v2/transactions';

/**
 * Affiliate tracking with Tolt for providers Tolt has no built-in connector for
 * (Paystack, PayPal, Lemon Squeezy). Two jobs:
 *   1. remember each referred user's Tolt customer id (saved right after signup), and
 *   2. report each successful payment so the referring partner earns a commission.
 *
 * Everything here is best effort: a Tolt outage or a missing key must NEVER break billing,
 * so reportPayment never throws. Env: TOLT_API_KEY (Tolt > Settings > Integrations > Tolt API),
 * TOLT_NGN_PER_USD (naira per dollar; needed only to report Paystack/NGN payments).
 */
@Injectable()
export class ToltService {
  private readonly logger = new Logger(ToltService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  /** First binding wins: a user's partner never changes once recorded. */
  async saveCustomerId(userId: string, customerId: string) {
    if (!isValidToltCustomerId(customerId)) {
      throw new BadRequestException('Invalid customer id.');
    }
    await this.prisma.user.updateMany({
      where: { id: userId, toltCustomerId: null } as any,
      data: { toltCustomerId: customerId } as any,
    });
    return { ok: true };
  }

  /** Report one successful charge. Never throws. amountMinor is the provider's smallest unit. */
  async reportPayment(p: { workspaceId: string; amountMinor: number; currency: string; chargeId: string }): Promise<void> {
    try {
      const apiKey = this.config.get<string>('TOLT_API_KEY');
      if (!apiKey || !p.chargeId) return;

      const ngnPerUsd = Number(this.config.get<string>('TOLT_NGN_PER_USD')) || undefined;
      const cents = toUsdCents(p.amountMinor, p.currency, ngnPerUsd);
      if (cents === null) {
        this.logger.warn(`Tolt: skipped ${p.chargeId} (${p.currency} ${p.amountMinor}); no USD conversion available.`);
        return;
      }

      const workspace = await this.prisma.workspace.findUnique({
        where: { id: p.workspaceId },
        select: { ownerId: true },
      });
      if (!workspace) return;

      const owner = (await this.prisma.user.findUnique({
        where: { id: workspace.ownerId },
        select: { toltCustomerId: true } as any,
      })) as any;
      const customerId: string | null | undefined = owner?.toltCustomerId;
      if (!customerId) return; // not a referred customer: nothing to credit

      await axios.post(
        TOLT_TRANSACTIONS_URL,
        { customer_id: customerId, amount: cents, charge_id: p.chargeId, source: 'api' },
        {
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          timeout: 8000,
        },
      );
      this.logger.log(`Tolt: reported ${p.chargeId} (${cents} cents) for workspace ${p.workspaceId}`);
    } catch (err: any) {
      // Replays of the same charge are expected (webhooks retry); log and move on.
      const detail = err?.response?.data ? JSON.stringify(err.response.data) : err?.message;
      this.logger.warn(`Tolt report failed for ${p.chargeId}: ${detail}`);
    }
  }
}
