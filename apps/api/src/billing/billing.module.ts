import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { LemonSqueezyService } from './lemonsqueezy.service';
import { PayPalService } from './paypal.service';
import { CommonModule } from '../common/common.module';
import { AuthModule } from '../auth/auth.module';
import { PostHogModule } from '../analytics/posthog.module';
import { AffiliateModule } from '../affiliate/affiliate.module';

@Module({
  imports: [CommonModule, AuthModule, PostHogModule, AffiliateModule],
  controllers: [BillingController],
  providers: [BillingService, LemonSqueezyService, PayPalService],
  exports: [BillingService],
})
export class BillingModule {}
