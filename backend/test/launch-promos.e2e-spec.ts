import { RideStatus } from '@prisma/client';
import { RidePromoService } from '../src/ride-promo/ride-promo.service';
import { HalykPayoutsService } from '../src/payouts/halyk-payouts.service';
import {
  authHeader,
  buildPhone,
  createE2eApp,
  createTaxiRide,
  E2eAppContext,
  makeReadyTaxiDriver,
  resetDatabase,
  resetRedis,
  seedVerifiedUserWithAccessToken,
} from './e2e/helpers';

describe('Launch promos E2E', () => {
  let ctx: E2eAppContext;

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await resetRedis(ctx.redis);
    await ctx.prisma.ridePromoSettings.create({
      data: { id: 'free-ride', enabled: true, startsAt: new Date(Date.now() - 60_000) },
    });
    await ctx.prisma.driverBonusSettings.create({
      data: { id: 'driver-bonus', enabled: true, startsAt: new Date(Date.now() - 60_000) },
    });
  });

  afterAll(async () => {
    await ctx?.app?.close();
  });

  async function seed() {
    const base = Date.now() % 9000;
    const passenger = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(base),
      role: 'PASSENGER',
      fullName: 'Promo Passenger',
    });
    const driver = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(base + 1),
      role: 'DRIVER',
      fullName: 'Promo Driver',
    });
    await makeReadyTaxiDriver(ctx.prisma, driver.user.id, 'Promo Driver');
    return { passenger, driver };
  }

  /** Accepts, drives and completes a ride that lasted ten minutes. */
  async function driveToEnd(rideId: string, driverToken: string) {
    const accept = await ctx.http.post(`/api/rides/${rideId}/accept`).set(authHeader(driverToken));
    expect(accept.status).toBe(201);
    for (const status of [RideStatus.DRIVER_ARRIVED, RideStatus.IN_PROGRESS]) {
      const res = await ctx.http
        .post(`/api/rides/${rideId}/status`)
        .set(authHeader(driverToken))
        .send({ status });
      expect(res.status).toBe(201);
    }
    await ctx.prisma.ride.update({
      where: { id: rideId },
      data: { startedAt: new Date(Date.now() - 10 * 60_000) },
    });
    const done = await ctx.http
      .post(`/api/rides/${rideId}/complete`)
      .set(authHeader(driverToken))
      .send({});
    expect(done.status).toBe(201);
    return ctx.prisma.ride.findUniqueOrThrow({ where: { id: rideId } });
  }

  it('makes every second completed ride free and owes the driver for it', async () => {
    const { passenger, driver } = await seed();

    const first = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(first.promoState).toBeNull();
    expect((await driveToEnd(first.id, driver.accessToken)).promoState).toBe('PAID_COUNTED');

    const status = await ctx.http.get('/api/promo/free-rides').set(authHeader(passenger.accessToken));
    expect(status.body).toMatchObject({ active: true, nextFree: true, freeLeft: 5 });

    const second = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(second.promoState).toBe('FREE');
    expect(Number(second.promoDiscount)).toBe(500);
    const settled = await driveToEnd(second.id, driver.accessToken);
    expect(settled.promoState).toBe('FREE_DONE');

    const third = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(third.promoState).toBeNull();

    const summary = await ctx.http
      .get('/api/drivers/promo-payouts')
      .set(authHeader(driver.accessToken));
    // 500 for the free ride plus 200 bonus for each of the two rides.
    expect(summary.body.due).toBe(900);
    expect(summary.body.bonus).toMatchObject({ ridesToday: 2, earnedToday: 400 });

    const promo = ctx.app.get(RidePromoService);
    const driverProfile = await ctx.prisma.driverProfile.findUniqueOrThrow({
      where: { userId: driver.user.id },
    });
    const payout = await promo.createPayout(driverProfile.id);
    expect(payout).toMatchObject({ amount: 900, rides: 1, bonuses: 2 });
    const after = await ctx.http
      .get('/api/drivers/promo-payouts')
      .set(authHeader(driver.accessToken));
    expect(after.body).toMatchObject({ due: 0, paidTotal: 900 });
  });

  it('lets the driver withdraw what they earned, once at a time, from the minimum up', async () => {
    const { passenger, driver } = await seed();
    const withdraw = () =>
      ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken));
    const summary = async () =>
      (await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(driver.accessToken))).body;

    const paid = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(paid.id, driver.accessToken);
    const free = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(free.id, driver.accessToken);
    // 500 for the free ride + 2 x 200 bonus = 900, below the 2000 default.
    expect((await withdraw()).status).toBe(400);

    await ctx.prisma.driverBonusSettings.update({
      where: { id: 'driver-bonus' },
      data: { minWithdrawal: 500 },
    });
    const request = await withdraw();
    expect(request.status).toBe(201);
    expect(request.body.amount).toBe(900);
    expect(await summary()).toMatchObject({
      due: 0,
      paidTotal: 0,
      withdrawal: { min: 500, pending: { amount: 900 } },
    });
    expect((await withdraw()).status).toBe(409);

    const promo = ctx.app.get(RidePromoService);
    await promo.rejectWithdrawal(request.body.id);
    expect(await summary()).toMatchObject({ due: 900, withdrawal: { pending: null } });

    const again = await withdraw();
    expect(again.status).toBe(201);
    await promo.markWithdrawalPaid(again.body.id);
    expect(await summary()).toMatchObject({ due: 0, paidTotal: 900, withdrawal: { pending: null } });
  });

  it('never pays the same request twice when the office closes it while a bank is involved', async () => {
    const { passenger, driver } = await seed();
    await ctx.prisma.driverBonusSettings.update({ where: { id: 'driver-bonus' }, data: { minWithdrawal: 500 } });
    const ride = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(ride.id, driver.accessToken);
    const free = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(free.id, driver.accessToken);
    const withdraw = () =>
      ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken));
    const promo = ctx.app.get(RidePromoService);

    // A Halyk page the driver opened a minute ago: Halyk knows nothing yet.
    const halykPayouts = ctx.app.get(HalykPayoutsService);
    const realClient = (halykPayouts as any).halyk;
    (halykPayouts as any).halyk = { enabled: true, payoutStatus: async () => ({ state: 'NOT_FOUND' }) };
    try {
      const request = await withdraw();
      await ctx.prisma.ridePromoPayout.update({
        where: { id: request.body.id },
        data: { provider: 'halyk', providerInvoiceId: '000123', providerStartedAt: new Date(Date.now() - 60_000) },
      });
      await expect(halykPayouts.assertOfficeMayClose(request.body.id)).rejects.toThrow(/страницу выплаты Halyk/);

      // Once that page has run out, the office may close it.
      await ctx.prisma.ridePromoPayout.update({
        where: { id: request.body.id },
        data: { providerStartedAt: new Date(Date.now() - 30 * 60_000) },
      });
      await expect(halykPayouts.assertOfficeMayClose(request.body.id)).resolves.toBeUndefined();
      await promo.rejectWithdrawal(request.body.id);
    } finally {
      (halykPayouts as any).halyk = realClient;
    }

    // The bank says paid at the moment the office presses reject: one wins,
    // and a paid request is never wiped back to "earned".
    for (let round = 0; round < 5; round++) {
      const request = await withdraw();
      expect(request.status).toBe(201);
      const results = await Promise.allSettled([
        promo.rejectWithdrawal(request.body.id),
        promo.markWithdrawalPaid(request.body.id),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const row = await ctx.prisma.ridePromoPayout.findUnique({ where: { id: request.body.id } });
      if (results[1].status === 'fulfilled') {
        expect(row?.status).toBe('PAID');
        expect(await ctx.prisma.ride.count({ where: { promoPayoutId: request.body.id } })).toBeGreaterThan(0);
        break;
      }
      expect(row).toBeNull();
    }
  });

  it('does not unlock a free ride by cancelling, and keeps an earned one through a cancel', async () => {
    const { passenger, driver } = await seed();

    const cancelled = await createTaxiRide(ctx.http, passenger.accessToken);
    await ctx.http.post(`/api/rides/${cancelled.id}/cancel`).set(authHeader(passenger.accessToken));
    const next = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(next.promoState).toBeNull();
    await driveToEnd(next.id, driver.accessToken);

    const free = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(free.promoState).toBe('FREE');
    await ctx.http.post(`/api/rides/${free.id}/cancel`).set(authHeader(passenger.accessToken));

    const stillFree = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(stillFree.promoState).toBe('FREE');
  });

  it('shows the office, day by day, who came back and paid without the promo', async () => {
    const { passenger, driver } = await seed();
    const admin = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone((Date.now() % 9000) + 5),
      role: 'ADMIN',
      fullName: 'Office',
    });
    // Yesterday: a first paid ride. Today: the free one, then a paid one.
    const first = await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    await ctx.prisma.ride.update({
      where: { id: first.id },
      data: { finishedAt: new Date(Date.now() - 24 * 3600 * 1000) },
    });
    await ctx.prisma.driverBonus.updateMany({
      where: { rideId: first.id },
      data: { createdAt: new Date(Date.now() - 24 * 3600 * 1000) },
    });
    const free = await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    expect(free.promoState).toBe('FREE_DONE');
    const paid = await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    expect(paid.promoState).toBe('PAID_COUNTED');

    const res = await ctx.http.get('/api/admin/ride-promo/daily?days=7').set(authHeader(admin.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(7);
    const [today, yesterday] = res.body.days;
    expect(today).toMatchObject({ rides: 2, drivers: 1, passengers: 1, newPassengers: 0, returningPaid: 1 });
    // 500 for the free ride and 200 bonus for each of today's two rides.
    expect(today.promoSpent).toBe(900);
    expect(yesterday).toMatchObject({ rides: 1, newPassengers: 1, returningPaid: 0 });
    expect(res.body.week).toMatchObject({ rides: 3, newPassengers: 1, returningPaid: 1, maxDrivers: 1 });

    const passengerTry = await ctx.http.get('/api/admin/ride-promo/daily').set(authHeader(passenger.accessToken));
    expect(passengerTry.status).toBe(403);
  });
});
