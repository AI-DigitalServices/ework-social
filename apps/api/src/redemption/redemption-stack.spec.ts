import { BadRequestException } from '@nestjs/common';
import { RedemptionService, MAX_LIFETIME_WORKSPACES } from './redemption.service';

const CODE = 'EWS-AAAA-BBBB-CCCC-DDDD';
const USER = 'user-1';

function make(o: {
  sub?: any;
  row?: any;
  ownerId?: string;
  lifetimeCount?: number;
}) {
  const tx = {
    subscription: { upsert: jest.fn().mockResolvedValue({}) },
    redemptionCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    workspace: {
      create: jest.fn().mockResolvedValue({ id: 'w-new', name: 'Lifetime workspace 2', slug: 'ws-abc' }),
    },
  };
  const prisma: any = {
    subscription: { findFirst: jest.fn().mockResolvedValue(o.sub ?? null) },
    redemptionCode: {
      findUnique: jest.fn().mockResolvedValue(
        o.row === undefined ? { id: 'c1', plan: 'GROWTH', source: 'appsumo', redeemedAt: null } : o.row,
      ),
    },
    workspace: {
      findUnique: jest.fn().mockResolvedValue({ ownerId: o.ownerId ?? USER }),
      count: jest.fn().mockResolvedValue(o.lifetimeCount ?? 1),
    },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  return { svc: new RedemptionService(prisma), prisma, tx };
}

const LIFETIME_SUB = { provider: 'appsumo', status: 'ACTIVE', plan: 'GROWTH' };

describe('Redemption: one code = one lifetime workspace', () => {
  it('first code unlocks the current workspace in place', async () => {
    const { svc, tx } = make({ sub: { provider: null, status: 'TRIALING', plan: 'FREE' } });
    const res: any = await svc.redeem('w1', USER, CODE);
    expect(res.ok).toBe(true);
    expect(res.workspace).toBeUndefined();
    expect(tx.subscription.upsert).toHaveBeenCalledTimes(1);
    expect(tx.workspace.create).not.toHaveBeenCalled();
  });

  it('second code creates a new lifetime workspace on the same account', async () => {
    const { svc, tx } = make({ sub: LIFETIME_SUB, lifetimeCount: 1 });
    const res: any = await svc.redeem('w1', USER, CODE);
    expect(res.ok).toBe(true);
    expect(res.workspace.id).toBe('w-new');
    const data = tx.workspace.create.mock.calls[0][0].data;
    expect(data.ownerId).toBe(USER);
    expect(data.subscription.create).toMatchObject({ plan: 'GROWTH', provider: 'appsumo', billingInterval: 'LIFETIME', status: 'ACTIVE' });
    // The code is claimed against the NEW workspace.
    expect(tx.redemptionCode.updateMany.mock.calls[0][0].data.redeemedWorkspaceId).toBe('w-new');
    // The existing workspace is left alone.
    expect(tx.subscription.upsert).not.toHaveBeenCalled();
  });

  it(`refuses once the account holds ${MAX_LIFETIME_WORKSPACES} lifetime workspaces`, async () => {
    const { svc, tx } = make({ sub: LIFETIME_SUB, lifetimeCount: MAX_LIFETIME_WORKSPACES });
    await expect(svc.redeem('w1', USER, CODE)).rejects.toThrow(BadRequestException);
    expect(tx.workspace.create).not.toHaveBeenCalled();
    expect(tx.redemptionCode.updateMany).not.toHaveBeenCalled();
  });

  it('only the workspace owner can add another lifetime workspace', async () => {
    const { svc, tx } = make({ sub: LIFETIME_SUB, ownerId: 'someone-else' });
    await expect(svc.redeem('w1', USER, CODE)).rejects.toThrow(/owner/);
    expect(tx.workspace.create).not.toHaveBeenCalled();
  });

  it('an already-used code never creates a workspace', async () => {
    const { svc, tx } = make({ sub: LIFETIME_SUB, row: { id: 'c1', plan: 'GROWTH', redeemedAt: new Date() } });
    await expect(svc.redeem('w1', USER, CODE)).rejects.toThrow(/already been redeemed/);
    expect(tx.workspace.create).not.toHaveBeenCalled();
  });

  it('an unknown code never creates a workspace', async () => {
    const { svc, tx } = make({ sub: LIFETIME_SUB, row: null });
    await expect(svc.redeem('w1', USER, CODE)).rejects.toThrow(/not valid/);
    expect(tx.workspace.create).not.toHaveBeenCalled();
  });

  it('a workspace with an active paid subscription still refuses', async () => {
    const { svc } = make({ sub: { provider: 'paystack', status: 'ACTIVE', plan: 'STARTER' } });
    await expect(svc.redeem('w1', USER, CODE)).rejects.toThrow(/active paid subscription/);
  });
});
