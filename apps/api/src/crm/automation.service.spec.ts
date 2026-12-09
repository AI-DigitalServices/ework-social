import { BadRequestException } from '@nestjs/common';

jest.mock('../email/email.service', () => ({ EmailService: class {} }));

import { AutomationService, AUTOMATION_EMAILS_PER_HOUR } from './automation.service';

function build() {
  const prisma: any = {
    automationRule: {
      create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'r1', ...data })),
      update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'r1', ...data })),
    },
  };
  return { prisma, svc: new AutomationService(prisma, {} as any) };
}

describe('AutomationService.updateRule', () => {
  it('only writes known fields: a caller cannot move a rule to another workspace or change its stage', async () => {
    const { svc, prisma } = build();
    await svc.updateRule('r1', {
      name: 'New name', isActive: false,
      workspaceId: 'OTHER', triggerStage: 'DORMANT', id: 'hijack',
    } as any);
    expect(prisma.automationRule.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { name: 'New name', isActive: false },
    });
  });

  it('refuses an empty update and bad values', async () => {
    const { svc } = build();
    await expect(svc.updateRule('r1', {} as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateRule('r1', { name: '' } as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateRule('r1', { subject: 42 } as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateRule('r1', { body: 'x'.repeat(10001) } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('an empty replyTo clears it', async () => {
    const { svc, prisma } = build();
    await svc.updateRule('r1', { replyTo: '' } as any);
    expect(prisma.automationRule.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { replyTo: null } });
  });
});

describe('AutomationService.createRule', () => {
  const ok = { name: 'Welcome', triggerStage: 'ACTIVE', subject: 'Hi {{name}}', body: 'Welcome aboard' };

  it('creates a valid rule in the given workspace', async () => {
    const { svc, prisma } = build();
    await svc.createRule('w1', ok);
    expect(prisma.automationRule.create).toHaveBeenCalledWith({ data: expect.objectContaining({ workspaceId: 'w1', name: 'Welcome' }) });
  });

  it('refuses a missing workspace, missing fields and an unknown stage', async () => {
    const { svc, prisma } = build();
    await expect(svc.createRule('', ok)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createRule('w1', { ...ok, name: '' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createRule('w1', { ...ok, triggerStage: 'WON' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.automationRule.create).not.toHaveBeenCalled();
  });
});

describe('AutomationService.triggerStageAutomation', () => {
  const RULE = { id: 'r1', name: 'Welcome lead', subject: 'Hi {{name}}', body: 'Hello {{name}}, thanks {{name}}!', replyTo: 'me@agency.com' };

  function build2(client: any = { id: 'c1', name: 'Ada', email: 'ada@x.com' }) {
    const prisma: any = {
      automationRule: { findMany: jest.fn().mockResolvedValue([RULE]) },
      client: { findUnique: jest.fn().mockResolvedValue(client) },
      workspace: { findUnique: jest.fn().mockResolvedValue({ name: 'Acme' }) },
      activity: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const email: any = { sendAutomationEmail: jest.fn().mockResolvedValue(undefined) };
    return { prisma, email, svc: new AutomationService(prisma, email) };
  }

  it('sends once, replaces every placeholder, and records the email on the contact', async () => {
    const { svc, prisma, email } = build2();
    await svc.triggerStageAutomation('w1', 'c1', 'LEAD');
    expect(email.sendAutomationEmail).toHaveBeenCalledTimes(1);
    expect(email.sendAutomationEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'ada@x.com', subject: 'Hi Ada', body: 'Hello Ada, thanks Ada!', replyTo: 'me@agency.com',
    }));
    expect(prisma.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ clientId: 'c1', type: 'EMAIL_SENT', metadata: expect.objectContaining({ ruleId: 'r1', automation: true }) }),
    });
  });

  it('never sends the same rule to the same contact twice', async () => {
    const { svc, prisma, email } = build2();
    prisma.activity.findFirst.mockResolvedValue({ id: 'a1' });
    await svc.triggerStageAutomation('w1', 'c1', 'LEAD');
    expect(email.sendAutomationEmail).not.toHaveBeenCalled();
  });

  it('stops at the hourly cap for a workspace', async () => {
    const { svc, prisma, email } = build2();
    prisma.activity.count.mockResolvedValue(AUTOMATION_EMAILS_PER_HOUR);
    await svc.triggerStageAutomation('w1', 'c1', 'LEAD');
    expect(email.sendAutomationEmail).not.toHaveBeenCalled();
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('HTML in a contact name is escaped and newlines cannot enter the subject', async () => {
    const { svc, email } = build2({ id: 'c1', name: '<a href="https://evil.test">Click</a>\nBcc: x@y.z', email: 'ada@x.com' });
    await svc.triggerStageAutomation('w1', 'c1', 'LEAD');
    const sent = email.sendAutomationEmail.mock.calls[0][0];
    expect(sent.body).not.toContain('<a');
    expect(sent.body).toContain('&lt;a href=&quot;https://evil.test&quot;&gt;');
    expect(sent.subject).not.toMatch(/[\r\n]/);
  });

  it('a failed email is not recorded as sent and does not throw', async () => {
    const { svc, prisma, email } = build2();
    email.sendAutomationEmail.mockRejectedValue(new Error('Resend refused the email (daily_quota_exceeded)'));
    await expect(svc.triggerStageAutomation('w1', 'c1', 'LEAD')).resolves.toBeUndefined();
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('skips a contact with no email address', async () => {
    const { svc, email } = build2({ id: 'c1', name: 'Insta user', email: null });
    await svc.triggerStageAutomation('w1', 'c1', 'LEAD');
    expect(email.sendAutomationEmail).not.toHaveBeenCalled();
  });
});
