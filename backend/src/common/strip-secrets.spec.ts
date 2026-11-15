import { Prisma } from '@prisma/client';
import { stripSecrets } from './strip-secrets';

describe('stripSecrets', () => {
  it('drops hashes and push tokens from nested user rows', () => {
    const ride = {
      id: 'r1',
      createdAt: new Date('2026-11-15T00:00:00Z'),
      estimatedPrice: new Prisma.Decimal(500),
      driver: {
        fullName: 'Айбек',
        user: { phone: '+77000000002', password: '$2b$x', refreshTokenHash: '$2b$y', pushToken: 'Expo[1]' },
      },
      stops: [{ user: { password: 'p' } }],
    };

    const out = stripSecrets(ride);

    expect(out.driver.user).toEqual({ phone: '+77000000002' });
    expect(out.stops[0].user).toEqual({});
    expect(out.createdAt).toBeInstanceOf(Date);
    expect(Number(out.estimatedPrice)).toBe(500);
    // The original object the service may still hold is left as it was.
    expect(ride.driver.user.password).toBe('$2b$x');
  });

  it('passes primitives and null through', () => {
    expect(stripSecrets(null)).toBeNull();
    expect(stripSecrets('x')).toBe('x');
    expect(stripSecrets(3)).toBe(3);
  });
});
