import { BadRequestException } from '@nestjs/common';

jest.mock('./automation.service', () => ({ AutomationService: class {} }));
jest.mock('../analytics/posthog.service', () => ({ PostHogService: class {} }));
jest.mock('../webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
jest.mock('../common/plan-guard.service', () => ({ PlanGuardService: class {} }));

import { CrmService } from './crm.service';

const found = (id: string) => ({ id, name: 'Contact ' + id, email: id + '@x.com', company: null, stage: 'DORMANT' });

function build(rows: any[] = [found('c1'), found('c2')]) {
  const order: string[] = [];
  const prisma: any = {
    $transaction: jest.fn().mockImplementation(async (ops: any[]) => Promise.all(ops)),
    client: {
      findMany: jest.fn().mockResolvedValue(rows),
      findUnique: jest.fn().mockResolvedValue(found('c1')),
      delete: jest.fn().mockImplementation(async () => { order.push('client'); return found('c1'); }),
      deleteMany: jest.fn().mockImplementation(async () => { order.push('client'); return { count: rows.length }; }),
    },
    note: { deleteMany: jest.fn().mockImplementation(async () => { order.push('notes'); return { count: 0 }; }) },
    task: { deleteMany: jest.fn().mockImplementation(async () => { order.push('tasks'); return { count: 0 }; }) },
  };
  const webhooks: any = { dispatch: jest.fn().mockResolvedValue(undefined) };
  const planGuard: any = { assertCanWrite: jest.fn().mockResolvedValue({}) };
  const svc = new CrmService(prisma, { triggerStageAutomation: jest.fn() } as any, { capture: jest.fn() } as any, webhooks, planGuard);
  const access = jest.spyOn(svc as any, 'assertClientWriteAccess').mockResolvedValue({ workspaceId: 'w1', role: 'OWNER' });
  return { svc, prisma, webhooks, access, order };
}

describe('CRM delete', () => {
  it('a single delete removes notes and tasks before the contact, in one transaction', async () => {
    const { svc, prisma, order } = build();
    await svc.deleteClient('c1', 'u1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.note.deleteMany).toHaveBeenCalledWith({ where: { clientId: 'c1' } });
    expect(prisma.task.deleteMany).toHaveBeenCalledWith({ where: { clientId: 'c1' } });
    expect(order).toEqual(['notes', 'tasks', 'client']);
  });

  it('bulk delete is scoped to the workspace, runs one write check, and returns the count', async () => {
    const { svc, prisma, access, order } = build();
    const res = await svc.deleteClients('w1', ['c1', 'c2', 'c1'], 'u1');
    expect(res).toEqual({ deleted: 2 });
    expect(prisma.client.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['c1', 'c2'] }, workspaceId: 'w1' } }));
    expect(access).toHaveBeenCalledTimes(1);
    expect(prisma.note.deleteMany).toHaveBeenCalledWith({ where: { clientId: { in: ['c1', 'c2'] } } });
    expect(prisma.client.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['c1', 'c2'] }, workspaceId: 'w1' } });
    expect(order).toEqual(['notes', 'tasks', 'client']);
  });

  it('fires client.deleted once per contact', async () => {
    const { svc, webhooks } = build();
    await svc.deleteClients('w1', ['c1', 'c2'], 'u1');
    expect(webhooks.dispatch).toHaveBeenCalledTimes(2);
    expect(webhooks.dispatch).toHaveBeenCalledWith('w1', 'client.deleted', expect.objectContaining({ clientId: 'c1' }));
  });

  it('ids from another workspace are ignored; if none match nothing is deleted or checked', async () => {
    const { svc, prisma, access } = build([]);
    const res = await svc.deleteClients('w1', ['x1'], 'u1');
    expect(res).toEqual({ deleted: 0 });
    expect(access).not.toHaveBeenCalled();
    expect(prisma.client.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects an empty list, a missing workspace and more than 200 contacts', async () => {
    const { svc, prisma } = build();
    await expect(svc.deleteClients('w1', [], 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.deleteClients('w1', 'nope' as any, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.deleteClients('', ['c1'], 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.deleteClients('w1', Array.from({ length: 201 }, (_, i) => 'c' + i), 'u1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.client.deleteMany).not.toHaveBeenCalled();
  });
});
