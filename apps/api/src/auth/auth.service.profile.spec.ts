import { BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';

function build(user: any) {
  const prisma: any = { user: { findUnique: jest.fn().mockResolvedValue(user), update: jest.fn().mockResolvedValue({ id: 'u1', name: 'Ada' }) } };
  const svc: any = Object.create(AuthService.prototype);
  svc.prisma = prisma;
  return { svc: svc as AuthService, prisma };
}

describe('AuthService profile', () => {
  it('saves a trimmed name for the signed-in user only', async () => {
    const { svc, prisma } = build(null);
    await svc.updateProfile('u1', '  Ada ');
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { name: 'Ada' }, select: { id: true, name: true } });
  });

  it('refuses an empty, non-text or very long name', async () => {
    const { svc, prisma } = build(null);
    for (const bad of ['', '   ', undefined, 5, 'x'.repeat(101)]) {
      await expect(svc.updateProfile('u1', bad)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('changes the password only when the current one is right', async () => {
    const { svc, prisma } = build({ id: 'u1', password: await bcrypt.hash('old-pass-1', 4) });
    await expect(svc.changePassword('u1', 'wrong', 'new-pass-1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.changePassword('u1', undefined as any, 'new-pass-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    await svc.changePassword('u1', 'old-pass-1', 'new-pass-1');
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('tells Google sign-in users how to set a password', async () => {
    const { svc } = build({ id: 'u1', password: null });
    await expect(svc.changePassword('u1', 'a', 'new-pass-1')).rejects.toThrow(/Google/);
  });
});
