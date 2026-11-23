import { BadRequestException } from '@nestjs/common';
import { PhoneOtpPurpose, UserRole } from '@prisma/client/index';
import { AuthService } from './auth.service';

describe('AuthService.startPhoneVerification', () => {
  const phone = '+77011234567';

  function build(existingUser: any) {
    const created: any[] = [];
    const prisma = {
      phoneOtpSession: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockImplementation(({ data }) => {
          const session = { id: `s${created.length + 1}`, ...data };
          created.push(session);
          return Promise.resolve(session);
        }),
      },
      user: { findUnique: jest.fn().mockResolvedValue(existingUser) },
    };
    const usersService = {
      findByPhone: jest.fn().mockResolvedValue(existingUser),
      findOne: jest.fn().mockResolvedValue(existingUser),
    };
    const config = { get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'production' : undefined)) };
    const telegram = { buildStartUrl: jest.fn((id: string) => `https://t.me/bot?start=${id}`) };
    const service = new AuthService(
      usersService as any,
      {} as any,
      prisma as any,
      config as any,
      telegram as any,
      { enabled: false, secondsUntilNext: async () => 0 } as any,
    );
    // Legacy-role migration is out of scope here.
    jest.spyOn(service as any, 'normalizeLegacyUser').mockResolvedValue(existingUser);
    return { service, created };
  }

  it('starts a login for a known number, with no password', async () => {
    const user = { id: 'u1', role: UserRole.PASSENGER, isDeleted: false };
    const { service, created } = build(user);

    const result = await service.startPhoneVerification({ phone });

    expect(result).toMatchObject({ flow: 'LOGIN', sessionId: 's1' });
    expect(created[0]).toMatchObject({
      purpose: PhoneOtpPurpose.LOGIN,
      payload: { userId: 'u1', role: UserRole.PASSENGER },
    });
  });

  it('asks for a name before signing up an unknown number', async () => {
    const { service, created } = build(null);

    await expect(service.startPhoneVerification({ phone })).resolves.toEqual({ needsName: true });
    await expect(service.startPhoneVerification({ phone, fullName: '   ' })).resolves.toEqual({
      needsName: true,
    });
    expect(created).toHaveLength(0);
  });

  it('starts a passenger sign-up once the name is given', async () => {
    const { service, created } = build(null);

    const result = await service.startPhoneVerification({ phone, fullName: ' Айгерим ' });

    expect(result).toMatchObject({ flow: 'REGISTER' });
    expect(created[0].purpose).toBe(PhoneOtpPurpose.REGISTER);
    expect(created[0].payload).toMatchObject({
      phone,
      role: UserRole.PASSENGER,
      fullName: 'Айгерим',
    });
    expect(String(created[0].payload.passwordHash)).toMatch(/^\$2[aby]\$/);
  });

  it('keeps a chosen role for sign-up', async () => {
    const { service, created } = build(null);

    await service.startPhoneVerification({ phone, fullName: 'Кафе', role: UserRole.MERCHANT });

    expect(created[0].payload).toMatchObject({ role: UserRole.MERCHANT });
  });

  it('refuses the admin number', async () => {
    const { service } = build({ id: 'a1', role: UserRole.ADMIN, isDeleted: false });

    await expect(service.startPhoneVerification({ phone })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
