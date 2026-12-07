import { Module } from '@nestjs/common';
import { ToltService } from './tolt.service';
import { AffiliateController } from './affiliate.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [AffiliateController],
  providers: [ToltService],
  exports: [ToltService],
})
export class AffiliateModule {}
