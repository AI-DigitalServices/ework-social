import {
  Controller, Get, Post, Patch, Delete,
  Body, Param, Query, UseGuards, Req, Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CrmService } from './crm.service';
import { CreateClientDto } from './dto/create-client.dto';
import { CreateNoteDto } from './dto/create-note.dto';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { AutomationService } from './automation.service';
import { JwtGuard } from '../auth/jwt.guard';
import { PlanGuardService } from '../common/plan-guard.service';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard';
import { WriterRoleGuard } from '../common/role.guards';
import { PrismaService } from '../prisma/prisma.service';
import { assertRecordWriteAccess } from '../common/record-access.util';

@Controller('crm')
@UseGuards(JwtGuard, WorkspaceMemberGuard)
export class CrmController {
  constructor(
    private crmService: CrmService,
    private automationService: AutomationService,
    private planGuard: PlanGuardService,
    private prisma: PrismaService,
  ) {}

  @Get('clients')
  getClients(
    @Query('workspaceId') workspaceId: string,
    @Query('stage') stage?: string,
    @Query('source') source?: string,
    @Query('assignedToId') assignedToId?: string,
  ) {
    return this.crmService.getClients(workspaceId, { stage, source, assignedToId });
  }

  @Get('clients/export/csv')
  async exportClients(
    @Query('workspaceId') workspaceId: string,
    @Res() res: Response,
  ) {
    // 🔒 Growth+ required — CSV export is a power-user / agency feature
    await this.planGuard.checkCrmExportAccess(workspaceId);
    const csv = await this.crmService.exportClients(workspaceId);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="contacts.csv"');
    res.send(csv);
  }

  @Get('clients/:id')
  getClient(@Param('id') id: string, @Req() req: any) {
    return this.crmService.getClient(id, req.user.sub);
  }

  @Get('clients/:id/activity')
  async getActivityLog(
    @Param('id') clientId: string,
    @Query('workspaceId') workspaceId: string,
    @Req() req: any,
  ) {
    // 🔒 Growth+ required — activity history is a full-CRM feature
    await this.planGuard.checkCrmActivityLogAccess(workspaceId);
    return this.crmService.getActivityLog(clientId, req.user.sub);
  }

  @Post('clients')
  @UseGuards(WriterRoleGuard)
  async createClient(@Body() dto: CreateClientDto) {
    // Enforces the plan's contact limit and refuses read-only workspaces.
    await this.planGuard.checkClientLimit(dto.workspaceId);
    return this.crmService.createClient(dto);
  }

  @Patch('clients/:id')
  async updateClient(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    // The workspace comes from the contact itself, never from the request body (the page does not
    // send one, and a caller-supplied value could point at somebody else's plan).
    const record = await this.prisma.client.findUnique({ where: { id }, select: { workspaceId: true } });
    // 🔒 Basic details (name, email, phone, company, tags) are open to every plan.
    // Deal value and follow-up date need Growth+.
    if (record && (body?.dealValue !== undefined || body?.nextFollowUpAt !== undefined)) {
      await this.planGuard.checkCrmFullAccess(record.workspaceId);
    }
    return this.crmService.updateClient(id, { ...body, userId: req.user.sub });
  }

  @Patch('clients/:id/stage')
  updateStage(@Param('id') id: string, @Body() dto: UpdateStageDto, @Req() req: any) {
    return this.crmService.updateStage(id, dto.stage, req.user.sub);
  }

  @Delete('clients/:id')
  deleteClient(@Param('id') id: string, @Req() req: any) {
    return this.crmService.deleteClient(id, req.user.sub);
  }

  @Post('clients/bulk-delete')
  bulkDeleteClients(@Body() body: { workspaceId: string; ids: string[] }, @Req() req: any) {
    return this.crmService.deleteClients(body?.workspaceId, body?.ids, req.user.sub);
  }

  @Post('notes')
  addNote(@Body() dto: CreateNoteDto, @Req() req: any) {
    return this.crmService.addNote({ ...dto, userId: req.user.sub });
  }

  @Post('tasks')
  addTask(@Body() dto: CreateTaskDto, @Req() req: any) {
    return this.crmService.addTask({ ...dto, userId: req.user.sub });
  }

  @Patch('tasks/:id/toggle')
  toggleTask(@Param('id') id: string, @Req() req: any) {
    return this.crmService.toggleTask(id, req.user.sub);
  }

  @Get('pipeline/:workspaceId')
  async getPipelineStats(@Param('workspaceId') workspaceId: string) {
    // 🔒 Starter+ required — pipeline Kanban view
    await this.planGuard.checkCrmPipelineAccess(workspaceId);
    return this.crmService.getPipelineStats(workspaceId);
  }

  @Get('automations/:workspaceId')
  getAutomations(@Param('workspaceId') workspaceId: string) {
    return this.automationService.getRules(workspaceId);
  }

  @Post('automations')
  @UseGuards(WriterRoleGuard)
  async createAutomation(@Body() body: any) {
    await this.planGuard.assertCanWrite(body.workspaceId);
    return this.automationService.createRule(body.workspaceId, body);
  }

  @Patch('automations/:id')
  async updateAutomation(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    await assertRecordWriteAccess(this.prisma, this.planGuard, {
      model: 'automationRule', id, userId: req.user.sub, label: 'Rule',
    });
    return this.automationService.updateRule(id, body);
  }

  @Delete('automations/:id')
  async deleteAutomation(@Param('id') id: string, @Req() req: any) {
    await assertRecordWriteAccess(this.prisma, this.planGuard, {
      model: 'automationRule', id, userId: req.user.sub, label: 'Rule',
    });
    return this.automationService.deleteRule(id);
  }
}
