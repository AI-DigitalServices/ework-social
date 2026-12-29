import { BadRequestException, ForbiddenException } from '@nestjs/common';

jest.mock('../social/social.service', () => ({ SocialService: class {} }));
jest.mock('../twitter/twitter-poller.service', () => ({ TwitterPollerService: class {} }));
jest.mock('../webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
jest.mock('../analytics/posthog.service', () => ({ PostHogService: class {} }));

import { SchedulerService } from './scheduler.service';

function build(counts: number[] = [1, 2], post: any = null) {
  const updateMany = jest.fn();
  counts.forEach((count) => updateMany.mockResolvedValueOnce({ count }));
  const prisma: any = {
    post: { updateMany, update: jest.fn(), findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(post) },
    workspaceMember: { findFirst: jest.fn().mockResolvedValue({ role: 'EDITOR' }) },
    $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
  };
  const planGuard: any = { assertCanWrite: jest.fn().mockResolvedValue({}) };
  const social: any = { publishToLinkedIn: jest.fn() };
  const svc = new SchedulerService(prisma, planGuard, {} as any, social, {} as any, {} as any, {} as any);
  return { svc, prisma, planGuard, social };
}

describe('SchedulerService archive', () => {
  it('cancels the schedule of scheduled posts, keeps other statuses, and reports skipped ones', async () => {
    const { svc, prisma } = build([1, 2]);
    await expect(svc.archivePosts('w1', ['a', 'b', 'c', 'd', 'a'], 'EDITOR')).resolves.toEqual({ archived: 3, unscheduled: 1, skipped: 1 });
    const [first, second] = prisma.post.updateMany.mock.calls.map((c: any) => c[0]);
    expect(first.where).toMatchObject({ workspaceId: 'w1', status: 'SCHEDULED', archivedAt: null });
    expect(first.data).toMatchObject({ status: 'DRAFT', scheduledAt: null, archivedAt: expect.any(Date) });
    expect(second.where).toMatchObject({ workspaceId: 'w1', status: { in: ['DRAFT', 'FAILED', 'PUBLISHED'] } });
    expect(Object.keys(second.data)).toEqual(['archivedAt']);
  });

  it('a viewer or non-member cannot archive or restore', async () => {
    for (const role of ['VIEWER', 'NONE']) {
      const { svc, prisma } = build();
      await expect(svc.archivePosts('w1', ['a'], role)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(svc.unarchivePosts('w1', ['a'], role)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.post.updateMany).not.toHaveBeenCalled();
    }
  });

  it('refuses a bad id list and a read-only workspace', async () => {
    const { svc, prisma, planGuard } = build();
    for (const bad of [undefined, [], 'a', [1], [''], Array.from({ length: 201 }, (_, i) => `p${i}`)]) {
      await expect(svc.archivePosts('w1', bad, 'OWNER')).rejects.toBeInstanceOf(BadRequestException);
    }
    planGuard.assertCanWrite.mockRejectedValue(new ForbiddenException('ended'));
    await expect(svc.archivePosts('w1', ['a'], 'OWNER')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.post.updateMany).not.toHaveBeenCalled();
  });

  it('restores only archived posts of this workspace', async () => {
    const { svc, prisma } = build([1]);
    await expect(svc.unarchivePosts('w1', ['a'], 'ADMIN')).resolves.toEqual({ restored: 1 });
    expect(prisma.post.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] }, workspaceId: 'w1', archivedAt: { not: null } }, data: { archivedAt: null } });
  });

  it('an archived post cannot be edited, retried or published', async () => {
    const { svc, prisma, social } = build([], { id: 'p1', workspaceId: 'w1', status: 'FAILED', archivedAt: new Date() });
    await expect(svc.updatePost('p1', { content: 'x' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.retryPost('p1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.publishNow('p1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.post.update).not.toHaveBeenCalled();
    expect(social.publishToLinkedIn).not.toHaveBeenCalled();
  });

  it('lists hide archived posts by default, and the publishing queue never picks them', async () => {
    const { svc, prisma } = build();
    await svc.getPosts('w1');
    await svc.getPosts('w1', true);
    await svc.processScheduledPosts();
    const wheres = prisma.post.findMany.mock.calls.map((c: any) => c[0].where);
    expect(wheres[0].archivedAt).toBeNull();
    expect(wheres[1].archivedAt).toEqual({ not: null });
    expect(wheres[2]).toMatchObject({ status: 'SCHEDULED', archivedAt: null });
  });
});
