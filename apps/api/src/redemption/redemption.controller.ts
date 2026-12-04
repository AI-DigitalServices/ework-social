import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { RedemptionService } from './redemption.service';
import { JwtGuard } from '../auth/jwt.guard';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard';
import { ManagerRoleGuard } from '../common/role.guards';

/** POST /api/redeem/:workspaceId  { code }  - workspace owners and admins only. */
@Controller('redeem')
@UseGuards(JwtGuard, WorkspaceMemberGuard)
export class RedemptionController {
  constructor(private redemption: RedemptionService) {}

  @Post(':workspaceId')
  @UseGuards(ManagerRoleGuard)
  redeem(@Param('workspaceId') workspaceId: string, @Req() req: any, @Body() body: { code?: string }) {
    return this.redemption.redeem(workspaceId, req.user.sub, body?.code ?? '');
  }
}
