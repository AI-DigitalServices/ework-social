import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ToltService } from './tolt.service';
import { JwtGuard } from '../auth/jwt.guard';

/** POST /api/affiliate/customer  { customerId }  - called by the web app right after signup. */
@Controller('affiliate')
@UseGuards(JwtGuard)
export class AffiliateController {
  constructor(private tolt: ToltService) {}

  @Post('customer')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  link(@Req() req: any, @Body() body: { customerId?: string }) {
    return this.tolt.saveCustomerId(req.user.sub, body?.customerId ?? '');
  }
}
