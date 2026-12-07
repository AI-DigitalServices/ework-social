import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { CrmModule } from './crm/crm.module';
import { ScheduleModule } from '@nestjs/schedule';
import { SchedulerModule } from './scheduler/scheduler.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ResponderModule } from './responder/responder.module';
import { BillingModule } from './billing/billing.module';
import { SocialModule } from './social/social.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { WorkspaceModule } from './workspace/workspace.module';
import { AdminModule } from './admin/admin.module';
import { CommonModule } from './common/common.module';
import { AiModule } from './ai/ai.module';
import { ApprovalModule } from './approval/approval.module';
import { InboxModule } from './inbox/inbox.module';
import { PostHogModule } from './analytics/posthog.module';
import { RiscModule } from './risc/risc.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { TwitterModule } from './twitter/twitter.module';
import { LinkedInEngagementModule } from './linkedin/linkedin-engagement.module';
import { AgentModule } from './agent/agent.module';
import { AssetsModule } from './assets/assets.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { LeadsModule } from './leads/leads.module';
import { MobileModule } from './mobile/mobile.module';
import { AffiliateModule } from './affiliate/affiliate.module';
import { RedemptionModule } from './redemption/redemption.module';
import { PublicApiModule } from './public-api/public-api.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        name: 'global',
        ttl: 60000,
        limit: 100,
      },
      {
        name: 'auth',
        ttl: 60000,
        limit: 8,
      },
      {
        name: 'ai',
        ttl: 60000,
        limit: 20,
      },
    ]),
    PrismaModule,
    CommonModule,
    AuthModule,
    CrmModule,
    ScheduleModule.forRoot(),
    SchedulerModule,
    AnalyticsModule,
    ResponderModule,
    BillingModule,
    SocialModule,
    NotificationsModule,
    OnboardingModule,
    WorkspaceModule,
    AdminModule,
    AiModule,
    ApprovalModule,
    InboxModule,
    PostHogModule,
    RiscModule,
    WaitlistModule,
    TwitterModule,
    LinkedInEngagementModule,
    AgentModule,
    AssetsModule,
    WebhooksModule,
    LeadsModule,
    MobileModule,
    AffiliateModule,
    RedemptionModule,
    PublicApiModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
