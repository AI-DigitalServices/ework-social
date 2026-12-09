import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';

/** Safety cap: automatic emails one workspace can send per rolling hour. */
export const AUTOMATION_EMAILS_PER_HOUR = 30;

// Text typed by a form visitor must never be able to add markup or extra header lines to an email.
const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{\{(name|stage|workspace)\}\}/g, (_m, key: string) => vars[key]);

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);

  constructor(
    private prisma: PrismaService,
    private email: EmailService,
  ) {}

  async getRules(workspaceId: string) {
    return this.prisma.automationRule.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createRule(workspaceId: string, data: {
    name: string;
    triggerStage: string;
    subject: string;
    body: string;
    replyTo?: string;
  }) {
    const stages = ['LEAD', 'CONTACTED', 'PROPOSAL', 'ACTIVE', 'DORMANT'];
    const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
    if (!workspaceId) throw new BadRequestException('workspaceId is required.');
    if (!text(data?.name, 120) || !text(data?.subject, 200) || !text(data?.body, 10000)) {
      throw new BadRequestException('Name, subject and body are required.');
    }
    if (!stages.includes(data.triggerStage)) {
      throw new BadRequestException(`triggerStage must be one of: ${stages.join(', ')}.`);
    }
    return this.prisma.automationRule.create({
      data: {
        workspaceId,
        name: data.name,
        triggerStage: data.triggerStage as any,
        subject: data.subject,
        body: data.body,
        replyTo: data.replyTo,
      },
    });
  }

  async updateRule(id: string, data: Partial<{
    name: string;
    subject: string;
    body: string;
    replyTo: string;
    isActive: boolean;
  }>) {
    // Whitelist: never write fields the caller merely included in the request
    // (workspaceId, triggerStage, id, ...).
    const clean: Record<string, any> = {};
    const fields: Array<[string, number]> = [['name', 120], ['subject', 200], ['body', 10000], ['replyTo', 320]];
    for (const [key, max] of fields) {
      const v = (data as any)?.[key];
      if (v === undefined) continue;
      if (typeof v !== 'string' || v.length > max || (key !== 'replyTo' && !v.trim())) {
        throw new BadRequestException(`${key} is invalid.`);
      }
      clean[key] = key === 'replyTo' && v === '' ? null : v;
    }
    if ((data as any)?.isActive !== undefined) clean.isActive = !!(data as any).isActive;
    if (Object.keys(clean).length === 0) throw new BadRequestException('Nothing to update.');
    return this.prisma.automationRule.update({
      where: { id },
      data: clean,
    });
  }

  async deleteRule(id: string) {
    return this.prisma.automationRule.delete({ where: { id } });
  }

  async triggerStageAutomation(workspaceId: string, clientId: string, newStage: string) {
    // Find active rules for this stage
    const rules = await this.prisma.automationRule.findMany({
      where: { workspaceId, triggerStage: newStage as any, isActive: true },
    });

    if (rules.length === 0) return;

    // Get client details
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
    });

    if (!client?.email) {
      this.logger.log(`No email for client ${clientId} — skipping automation`);
      return;
    }

    // Get workspace name for personalization
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });

    const workspaceName = workspace?.name || 'Our Agency';
    for (const rule of rules) {
      try {
        // Once per rule per contact, whatever triggered it (stage change, website lead, API).
        const already = await this.prisma.activity.findFirst({
          where: { clientId, type: 'EMAIL_SENT', metadata: { path: ['ruleId'], equals: rule.id } },
          select: { id: true },
        });
        if (already) {
          this.logger.log(`Automation "${rule.name}" already emailed client ${clientId} — skipping`);
          continue;
        }

        // Hourly cap per workspace, so a flood of fake sign-ups cannot turn into a flood of emails.
        const sentLastHour = await this.prisma.activity.count({
          where: {
            type: 'EMAIL_SENT',
            createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
            client: { workspaceId },
            metadata: { path: ['automation'], equals: true },
          },
        });
        if (sentLastHour >= AUTOMATION_EMAILS_PER_HOUR) {
          this.logger.warn(`Automation email cap (${AUTOMATION_EMAILS_PER_HOUR}/hour) reached for workspace ${workspaceId} — skipping`);
          continue;
        }

        const subject = oneLine(fill(rule.subject, { name: oneLine(client.name), stage: newStage, workspace: oneLine(workspaceName) }));
        const body = fill(rule.body, { name: escapeHtml(client.name), stage: newStage, workspace: escapeHtml(workspaceName) });

        await this.email.sendAutomationEmail({
          to: client.email,
          subject,
          body,
          replyTo: rule.replyTo ?? undefined,
          workspaceName: workspace?.name || 'eWork Social',
        });
        this.logger.log(`Automation email sent to ${client.email} for stage ${newStage}`);

        // Show it on the contact and use it for the once-only and hourly checks above.
        await this.prisma.activity
          .create({
            data: {
              clientId,
              type: 'EMAIL_SENT',
              description: `Automation email "${rule.name}" sent`,
              metadata: { ruleId: rule.id, ruleName: rule.name, stage: newStage, automation: true },
            },
          })
          .catch((e: any) => this.logger.error(`Could not record automation email on client ${clientId}`, e));
      } catch (err) {
        this.logger.error(`Failed to send automation email`, err);
      }
    }
  }
}
