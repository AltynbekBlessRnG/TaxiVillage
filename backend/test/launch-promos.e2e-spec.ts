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

  it('gives the passenger cashback on every second ride while the driver keeps the full fare', async () => {
    const { passenger, driver } = await seed();

    const first = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(first.promoState).toBeNull();
    expect((await driveToEnd(first.id, driver.accessToken)).promoState).toBe('PAID_COUNTED');

    const status = await ctx.http.get('/api/promo/cashback').set(authHeader(passenger.accessToken));
    expect(status.body).toMatchObject({
      promo: { active: true, nextCashback: true, cashbackLeft: 5 },
      balance: 0,
    });

    const second = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(second.promoState).toBe('CASHBACK');
    expect(Number(second.promoCashback)).toBe(500);
    const settled = await driveToEnd(second.id, driver.accessToken);
    expect(settled.promoState).toBe('CASHBACK_DONE');
    // The passenger paid the whole price; nothing is taken off it.
    expect(Number(settled.finalPrice)).toBe(Number(second.estimatedPrice));

    const third = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(third.promoState).toBeNull();

    const balance = await ctx.http.get('/api/promo/cashback').set(authHeader(passenger.accessToken));
    expect(balance.body).toMatchObject({ balance: 500, rides: [{ promoState: 'CASHBACK_DONE', promoCashback: 500 }] });

    // The driver is owed only the driver bonus: 200 for each of the two rides.
    const summary = await ctx.http
      .get('/api/drivers/promo-payouts')
      .set(authHeader(driver.accessToken));
    expect(summary.body.due).toBe(400);
    expect(summary.body.bonus).toMatchObject({ ridesToday: 2, earnedToday: 400 });

    const promo = ctx.app.get(RidePromoService);
    const driverProfile = await ctx.prisma.driverProfile.findUniqueOrThrow({
      where: { userId: driver.user.id },
    });
    const payout = await promo.createPayout(driverProfile.id);
    expect(payout).toMatchObject({ amount: 400, bonuses: 2 });
    const after = await ctx.http
      .get('/api/drivers/promo-payouts')
      .set(authHeader(driver.accessToken));
    expect(after.body).toMatchObject({ due: 0, paidTotal: 400 });
  });

  it('lets the passenger take cashback to Kaspi from the minimum, or all of it once no more can come', async () => {
    const { passenger, driver } = await seed();
    const withdraw = (kaspiPhone = '8 777 123 45 67') =>
      ctx.http.post('/api/promo/cashback/withdraw').set(authHeader(passenger.accessToken)).send({ kaspiPhone });
    const cashback = async () =>
      (await ctx.http.get('/api/promo/cashback').set(authHeader(passenger.accessToken))).body;

    for (let i = 0; i < 2; i++) {
      await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    }
    // 500 is below the 2000 default while more cashback can still come.
    expect(await cashback()).toMatchObject({ balance: 500, withdrawal: { min: 2000, canWithdraw: false } });
    expect((await withdraw()).status).toBe(400);

    // Once the passenger has used every cashback, the rest can go out.
    await ctx.prisma.ridePromoSettings.update({ where: { id: 'free-ride' }, data: { maxCashbacks: 1 } });
    expect((await withdraw('12345')).status).toBe(400);
    const request = await withdraw();
    expect(request.status).toBe(201);
    expect(request.body).toMatchObject({ amount: 500, kaspiPhone: '+77771234567' });
    expect((await withdraw()).status).toBe(409);
    expect(await cashback()).toMatchObject({
      balance: 0,
      withdrawal: { pending: { amount: 500 }, canWithdraw: false, kaspiPhone: '+77771234567' },
    });

    const admin = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone((Date.now() % 9000) + 7),
      role: 'ADMIN',
      fullName: 'Office',
    });
    const overview = await ctx.http.get('/api/admin/ride-promo').set(authHeader(admin.accessToken));
    expect(overview.body.cashbackRequests).toEqual([
      expect.objectContaining({ id: request.body.id, amount: 500, kaspiPhone: '+77771234567' }),
    ]);
    // A driver cannot close a passenger's request.
    expect(
      (await ctx.http.post(`/api/admin/ride-promo/cashback/${request.body.id}/paid`).set(authHeader(driver.accessToken))).status,
    ).toBe(403);

    const reject = await ctx.http
      .post(`/api/admin/ride-promo/cashback/${request.body.id}/reject`)
      .set(authHeader(admin.accessToken))
      .send({ note: 'Не тот номер' });
    expect(reject.status).toBe(201);
    expect(await cashback()).toMatchObject({ balance: 500, withdrawal: { pending: null, canWithdraw: true } });

    // Paid and rejected at the same moment: one wins, and a paid request
    // never goes back to the balance.
    const promo = ctx.app.get(RidePromoService);
    for (let round = 0; round < 5; round++) {
      const again = await withdraw();
      expect(again.status).toBe(201);
      const results = await Promise.allSettled([
        promo.rejectCashback(again.body.id),
        promo.markCashbackPaid(again.body.id),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      if (results[1].status === 'fulfilled') {
        expect(await cashback()).toMatchObject({ balance: 0, paidTotal: 500, withdrawal: { pending: null } });
        return;
      }
      expect(await cashback()).toMatchObject({ balance: 500 });
    }
  });

  it('lets the driver withdraw what they earned, once at a time, from the minimum up', async () => {
    const { passenger, driver } = await seed();
    const withdraw = () =>
      ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken));
    const summary = async () =>
      (await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(driver.accessToken))).body;

    const paid = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(paid.id, driver.accessToken);
    const cashbackRide = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(cashbackRide.id, driver.accessToken);
    // 2 x 200 bonus = 400, below the 2000 default.
    expect((await withdraw()).status).toBe(400);

    await ctx.prisma.driverBonusSettings.update({
      where: { id: 'driver-bonus' },
      data: { minWithdrawal: 300 },
    });
    const request = await withdraw();
    expect(request.status).toBe(201);
    expect(request.body.amount).toBe(400);
    expect(await summary()).toMatchObject({
      due: 0,
      paidTotal: 0,
      withdrawal: { min: 300, pending: { amount: 400 } },
    });
    expect((await withdraw()).status).toBe(409);

    const promo = ctx.app.get(RidePromoService);
    await promo.rejectWithdrawal(request.body.id);
    expect(await summary()).toMatchObject({ due: 400, withdrawal: { pending: null } });

    const again = await withdraw();
    expect(again.status).toBe(201);
    await promo.markWithdrawalPaid(again.body.id);
    expect(await summary()).toMatchObject({ due: 0, paidTotal: 400, withdrawal: { pending: null } });
  });

  it('never pays the same request twice when the office closes it while a bank is involved', async () => {
    const { passenger, driver } = await seed();
    await ctx.prisma.driverBonusSettings.update({ where: { id: 'driver-bonus' }, data: { minWithdrawal: 300 } });
    const ride = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(ride.id, driver.accessToken);
    const second = await createTaxiRide(ctx.http, passenger.accessToken);
    await driveToEnd(second.id, driver.accessToken);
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
        expect(await ctx.prisma.driverBonus.count({ where: { payoutId: request.body.id } })).toBeGreaterThan(0);
        break;
      }
      expect(row).toBeNull();
    }
  });

  it('does not unlock cashback by cancelling, and keeps an earned one through a cancel', async () => {
    const { passenger, driver } = await seed();

    const cancelled = await createTaxiRide(ctx.http, passenger.accessToken);
    await ctx.http.post(`/api/rides/${cancelled.id}/cancel`).set(authHeader(passenger.accessToken));
    const next = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(next.promoState).toBeNull();
    await driveToEnd(next.id, driver.accessToken);

    const earned = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(earned.promoState).toBe('CASHBACK');
    await ctx.http.post(`/api/rides/${earned.id}/cancel`).set(authHeader(passenger.accessToken));

    const stillEarned = await createTaxiRide(ctx.http, passenger.accessToken);
    expect(stillEarned.promoState).toBe('CASHBACK');
  });

  it('shows the office, day by day, who came back and what the promo cost', async () => {
    const { passenger, driver } = await seed();
    const admin = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone((Date.now() % 9000) + 5),
      role: 'ADMIN',
      fullName: 'Office',
    });
    // Yesterday: a first ride. Today: the cashback one, then a plain one.
    const first = await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    await ctx.prisma.ride.update({
      where: { id: first.id },
      data: { finishedAt: new Date(Date.now() - 24 * 3600 * 1000) },
    });
    await ctx.prisma.driverBonus.updateMany({
      where: { rideId: first.id },
      data: { createdAt: new Date(Date.now() - 24 * 3600 * 1000) },
    });
    const withCashback = await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    expect(withCashback.promoState).toBe('CASHBACK_DONE');
    const paid = await driveToEnd((await createTaxiRide(ctx.http, passenger.accessToken)).id, driver.accessToken);
    expect(paid.promoState).toBe('PAID_COUNTED');

    const res = await ctx.http.get('/api/admin/ride-promo/daily?days=7').set(authHeader(admin.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(7);
    const [today, yesterday] = res.body.days;
    expect(today).toMatchObject({ rides: 2, drivers: 1, passengers: 1, newPassengers: 0, returningPaid: 1 });
    // 500 cashback and 200 bonus for each of today's two rides.
    expect(today.promoSpent).toBe(900);
    expect(yesterday).toMatchObject({ rides: 1, newPassengers: 1, returningPaid: 0 });
    expect(res.body.week).toMatchObject({ rides: 3, newPassengers: 1, returningPaid: 1, maxDrivers: 1 });

    const passengerTry = await ctx.http.get('/api/admin/ride-promo/daily').set(authHeader(passenger.accessToken));
    expect(passengerTry.status).toBe(403);
  });
});
