import { Prisma, RidePromoState } from '@prisma/client';
import {
  localDayStart,
  cashbackFor,
  normalizeKaspiPhone,
  RidePromoService,
  routeKm,
} from './ride-promo.service';

const SETTINGS = {
  id: 'free-ride',
  enabled: true,
  startsAt: new Date('2026-11-01T00:00:00Z'),
  endsAt: null,
  cashbackCap: new Prisma.Decimal(500),
  maxCashbacks: 5,
  totalBudget: new Prisma.Decimal(150000),
  weeklyBudget: new Prisma.Decimal(37500),
  minWithdrawal: new Prisma.Decimal(2000),
};

function createPrisma(opts: {
  settings?: Partial<typeof SETTINGS> | null;
  paid?: number;
  used?: number;
  spent?: number;
  pairToday?: number;
  bonus?: Record<string, unknown> | null;
  ridesToday?: number;
  bonusSpent?: number;
}) {
  return {
    driverBonusSettings: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.bonus === undefined ? null : opts.bonus),
    },
    driverBonus: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: opts.bonusSpent ?? 0 } }),
      create: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    $executeRaw: jest.fn().mockResolvedValue(1),
    ridePromoSettings: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.settings === null ? null : { ...SETTINGS, ...opts.settings }),
    },
    ride: {
      count: jest.fn((args: any) => {
        if (args.where.driverBonusCounted) return Promise.resolve(opts.ridesToday ?? 0);
        if (args.where.driverId) return Promise.resolve(opts.pairToday ?? 0);
        if (args.where.promoState === RidePromoState.PAID_COUNTED) {
          return Promise.resolve(opts.paid ?? 0);
        }
        return Promise.resolve(opts.used ?? 0);
      }),
      aggregate: jest.fn((args: any) =>
        Promise.resolve({
          _sum: {
            promoCashback:
              args.where.promoState === RidePromoState.CASHBACK ? 0 : (opts.spent ?? 0),
          },
        }),
      ),
    },
  };
}

// Almaty points about 2 km apart.
const FROM = { lat: 43.238, lng: 76.889 };
const TO = { lat: 43.256, lng: 76.889 };
const NOW = new Date('2026-11-20T10:00:00Z');

function ride(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    createdAt: new Date('2026-11-20T09:40:00Z'),
    startedAt: new Date('2026-11-20T09:50:00Z'),
    passengerId: 'p1',
    driverId: 'd1',
    promoState: null as RidePromoState | null,
    estimatedPrice: new Prisma.Decimal(800),
    fromLat: FROM.lat,
    fromLng: FROM.lng,
    toLat: TO.lat,
    toLng: TO.lng,
    passenger: { userId: 'u-p', user: { pushToken: 'tok-p' } },
    driver: { userId: 'u-d', user: { pushToken: 'tok-d' } },
    ...overrides,
  };
}

const notifications = { sendPush: jest.fn().mockResolvedValue(undefined) } as any;

describe('ride promo helpers', () => {
  it('caps the cashback and never exceeds the price', () => {
    expect(cashbackFor(500, 800)).toBe(500);
    expect(cashbackFor(500, 300)).toBe(300);
    expect(cashbackFor(500, 800, 400)).toBe(400);
  });

  it('reads a Kaspi number the way people type it', () => {
    expect(normalizeKaspiPhone('+7 777 123 45 67')).toBe('+77771234567');
    expect(normalizeKaspiPhone('87771234567')).toBe('+77771234567');
    expect(normalizeKaspiPhone('777 123 45 67')).toBe('+77771234567');
    expect(normalizeKaspiPhone('+7 727 123 45 67')).toBeNull();
    expect(normalizeKaspiPhone('12345')).toBeNull();
    expect(normalizeKaspiPhone('')).toBeNull();
  });

  it('measures a route only when both ends are on the map', () => {
    expect(routeKm(FROM, TO)).toBeCloseTo(2, 0);
    expect(routeKm({ lat: 0, lng: 0 }, TO)).toBeNull();
  });

  it('starts local days and weeks at midnight in Kazakhstan', () => {
    // Friday 20 Nov, 03:00 local is 19 Nov 22:00 UTC.
    const at = new Date('2026-11-19T22:00:00Z');
    expect(localDayStart(at).toISOString()).toBe('2026-11-19T19:00:00.000Z');
    expect(localDayStart(at, true).toISOString()).toBe('2026-11-15T19:00:00.000Z');
  });
});

describe('RidePromoService.getPassengerStatus', () => {
  it('gives no cashback before the first ride is completed', async () => {
    const service = new RidePromoService(createPrisma({ paid: 0, used: 0 }) as any, notifications);
    const status = await service.getPassengerStatus('p1', undefined, NOW);
    expect(status).toMatchObject({ active: true, nextCashback: false, cashbackLeft: 5 });
  });

  it('gives cashback on the ride after a completed one', async () => {
    const service = new RidePromoService(createPrisma({ paid: 1, used: 0 }) as any, notifications);
    expect((await service.getPassengerStatus('p1', undefined, NOW)).nextCashback).toBe(true);
  });

  it('alternates: after a cashback ride the next one gives none', async () => {
    const service = new RidePromoService(createPrisma({ paid: 1, used: 1 }) as any, notifications);
    expect((await service.getPassengerStatus('p1', undefined, NOW)).nextCashback).toBe(false);
  });

  it('stops after five cashbacks', async () => {
    const service = new RidePromoService(createPrisma({ paid: 6, used: 5 }) as any, notifications);
    const status = await service.getPassengerStatus('p1', undefined, NOW);
    expect(status).toMatchObject({ nextCashback: false, cashbackLeft: 0 });
  });

  it('withholds earned cashback when the week budget is spent', async () => {
    const service = new RidePromoService(
      createPrisma({ paid: 1, used: 0, spent: 37200 }) as any,
      notifications,
    );
    const status = await service.getPassengerStatus('p1', undefined, NOW);
    expect(status).toMatchObject({ nextCashback: false, budgetExhausted: true });
  });

  it('is inactive until the admin switches it on', async () => {
    const service = new RidePromoService(createPrisma({ settings: null, paid: 1 }) as any, notifications);
    expect((await service.getPassengerStatus('p1', undefined, NOW)).active).toBe(false);
  });
});

async function settle(
  service: RidePromoService,
  prisma: any,
  r: ReturnType<typeof ride>,
  price: number,
  location: { lat: number; lng: number } | null,
) {
  const check = await service.checkRide(prisma, r, location, NOW);
  return service.settleOnComplete(prisma, r, price, check);
}

describe('RidePromoService.settleOnComplete', () => {
  it('counts a clean paid ride', async () => {
    const prisma = createPrisma({});
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma, ride(), 800, TO);
    expect(result).toMatchObject({ promoState: 'PAID_COUNTED', promoFlag: null });
  });

  it('does not let a passenger stack up cashback', async () => {
    const prisma = createPrisma({ paid: 1, used: 0 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma, ride(), 800, TO);
    expect(result?.promoState).toBe('PAID_SKIPPED');
    expect(result?.promoFlag).toContain('уже ждёт');
  });

  it('does not count a two-minute paid ride', async () => {
    const prisma = createPrisma({});
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma,
      ride({ startedAt: new Date('2026-11-20T09:58:00Z') }),
      800,
      TO);
    expect(result?.promoState).toBe('PAID_SKIPPED');
  });

  it('owes the passenger the capped cashback for a clean ride', async () => {
    const prisma = createPrisma({});
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma,
      ride({ promoState: 'CASHBACK' }),
      800,
      TO);
    expect(result?.promoState).toBe('CASHBACK_DONE');
    expect(Number(result?.promoCashback)).toBe(500);
  });

  it('sends a cashback ride finished far from its destination to review', async () => {
    const prisma = createPrisma({});
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma,
      ride({ promoState: 'CASHBACK' }),
      800,
      FROM);
    expect(result?.promoState).toBe('CASHBACK_REVIEW');
    expect(result?.promoFlag).toContain('от точки назначения');
  });

  it('flags a third promo ride of the same pair in one day', async () => {
    const prisma = createPrisma({ pairToday: 2 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma,
      ride({ promoState: 'CASHBACK' }),
      800,
      TO);
    expect(result?.promoState).toBe('CASHBACK_REVIEW');
  });

  it('flags passenger and driver on one phone', async () => {
    const prisma = createPrisma({});
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma,
      ride({ driver: { userId: 'u-d', user: { pushToken: 'tok-p' } } }),
      800,
      TO);
    expect(result?.promoState).toBe('PAID_SKIPPED');
  });

  it('keeps promised cashback after the promo is switched off', async () => {
    const prisma = createPrisma({ settings: { enabled: false } });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await settle(service, prisma,
      ride({ promoState: 'CASHBACK', estimatedPrice: new Prisma.Decimal(350) }),
      350,
      TO);
    expect(result?.promoState).toBe('CASHBACK_DONE');
    expect(Number(result?.promoCashback)).toBe(350);
  });

  it('ignores paid rides when the promo is off', async () => {
    const prisma = createPrisma({ settings: { enabled: false } });
    const service = new RidePromoService(prisma as any, notifications);
    expect(await settle(service, prisma, ride(), 800, TO)).toBeNull();
  });
});

const BONUS_ON = {
  id: 'driver-bonus',
  enabled: true,
  startsAt: new Date('2026-11-01T00:00:00Z'),
  endsAt: null,
  perRide: new Prisma.Decimal(200),
  maxRidesPerDay: 6,
  dailyTarget: 20,
  dailyTargetBonus: new Prisma.Decimal(2500),
  totalBudget: new Prisma.Decimal(120000),
  weeklyBudget: new Prisma.Decimal(30000),
};

describe('RidePromoService.awardDriverBonus', () => {
  const clean = { flags: [] as string[], routeUnknown: false };

  it('pays 200 for each of the first six clean rides of the day', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 5 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(prisma as any, { id: 'r6', driverId: 'd1' }, clean, NOW);
    expect(result).toEqual({ counted: true, awarded: 200 });
    expect(prisma.driverBonus.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ key: 'ride:r6', kind: 'RIDE' }),
    });
  });

  it('counts the seventh ride towards the day without paying for it', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 6 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(prisma as any, { id: 'r7', driverId: 'd1' }, clean, NOW);
    expect(result).toEqual({ counted: true, awarded: 0 });
    expect(prisma.driverBonus.create).not.toHaveBeenCalled();
  });

  it('adds 2500 on the twentieth ride of the day', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 19 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(prisma as any, { id: 'r20', driverId: 'd1' }, clean, NOW);
    expect(result).toEqual({ counted: true, awarded: 2500 });
    expect(prisma.driverBonus.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ key: 'daily:d1:2026-11-20', kind: 'DAILY_TARGET' }),
    });
  });

  it('neither pays nor counts a ride that failed a check', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 0 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(
      prisma as any,
      { id: 'r1', driverId: 'd1' },
      { flags: ['поездка 40 с'], routeUnknown: false },
      NOW,
    );
    expect(result).toEqual({ counted: false, awarded: 0 });
  });

  it('does not pay for a ride with no points on the map', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 0 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(
      prisma as any,
      { id: 'r1', driverId: 'd1' },
      { flags: [], routeUnknown: true },
      NOW,
    );
    expect(result).toEqual({ counted: false, awarded: 0 });
  });

  it('pays the target bonus on a later ride if it was missed, but only once', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 21 });
    const service = new RidePromoService(prisma as any, notifications);
    expect(
      await service.awardDriverBonus(prisma as any, { id: 'r22', driverId: 'd1' }, clean, NOW),
    ).toEqual({ counted: true, awarded: 2500 });

    prisma.driverBonus.findUnique.mockResolvedValue({ id: 'already' });
    expect(
      await service.awardDriverBonus(prisma as any, { id: 'r23', driverId: 'd1' }, clean, NOW),
    ).toEqual({ counted: true, awarded: 0 });
  });

  it('stops paying when the week pool is spent', async () => {
    const prisma = createPrisma({ bonus: BONUS_ON, ridesToday: 0, bonusSpent: 29900 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(prisma as any, { id: 'r1', driverId: 'd1' }, clean, NOW);
    expect(result).toEqual({ counted: true, awarded: 0 });
  });

  it('does nothing while the bonus is switched off', async () => {
    const prisma = createPrisma({ ridesToday: 0 });
    const service = new RidePromoService(prisma as any, notifications);
    const result = await service.awardDriverBonus(prisma as any, { id: 'r1', driverId: 'd1' }, clean, NOW);
    expect(result).toEqual({ counted: false, awarded: 0 });
  });
});
