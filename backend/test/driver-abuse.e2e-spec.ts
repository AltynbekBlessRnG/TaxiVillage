import { RideStatus } from '@prisma/client';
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
  waitForCondition,
} from './e2e/helpers';

/**
 * A driver who wants more than they earned. Each test is one trick; the
 * system must refuse it or make it pointless.
 */
describe('Drivers trying to cheat (E2E)', () => {
  let ctx: E2eAppContext;
  let seq = 0;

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
      data: { id: 'driver-bonus', enabled: true, startsAt: new Date(Date.now() - 60_000), minWithdrawal: 100 },
    });
  });

  afterAll(async () => {
    await ctx?.app?.close();
  });

  async function passenger() {
    seq += 1;
    return seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(1000 + seq),
      role: 'PASSENGER',
      fullName: `Passenger ${seq}`,
    });
  }

  async function driver() {
    seq += 1;
    const d = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(1000 + seq),
      role: 'DRIVER',
      fullName: `Driver ${seq}`,
    });
    await makeReadyTaxiDriver(ctx.prisma, d.user.id, `Driver ${seq}`);
    return d;
  }

  const post = (url: string, token: string, body: any = {}) =>
    ctx.http.post(url).set(authHeader(token)).send(body);

  async function driveToInProgress(rideId: string, token: string) {
    expect((await post(`/api/rides/${rideId}/accept`, token)).status).toBe(201);
    for (const status of [RideStatus.DRIVER_ARRIVED, RideStatus.IN_PROGRESS]) {
      expect((await post(`/api/rides/${rideId}/status`, token, { status })).status).toBe(201);
    }
    await ctx.prisma.ride.update({
      where: { id: rideId },
      data: { startedAt: new Date(Date.now() - 10 * 60_000) },
    });
  }

  it('cannot bill the passenger more than the agreed price', async () => {
    const p = await passenger();
    const d = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    await driveToInProgress(ride.id, d.accessToken);

    const done = await post(`/api/rides/${ride.id}/complete`, d.accessToken, { finalPrice: 99999 });
    const saved = await ctx.prisma.ride.findUniqueOrThrow({ where: { id: ride.id } });
    expect(done.status === 201 ? Number(saved.finalPrice) : 0).toBeLessThanOrEqual(Number(ride.estimatedPrice));
  });

  it('a driver whose position is unknown is not told the passenger is 9000 km away', async () => {
    const p = await passenger();
    const d = await driver();
    await ctx.prisma.driverProfile.update({
      where: { userId: d.user.id },
      data: { isOnline: true, lat: null, lng: null },
    });
    await ctx.redis.clearCachedLocation('driver', d.user.id);

    await createTaxiRide(ctx.http, p.accessToken);
    let offer: any = null;
    await waitForCondition(async () => {
      const res = await ctx.http.get('/api/rides/offer/current').set(authHeader(d.accessToken));
      offer = res.body;
      return Boolean(offer?.id);
    });
    expect(offer.pickupDistanceKm).toBeUndefined();
    expect(offer.pickupEtaMinutes).toBeUndefined();
  });

  it('only one of two drivers racing for a ride gets it', async () => {
    const p = await passenger();
    const a = await driver();
    const b = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);

    const results = await Promise.all([
      post(`/api/rides/${ride.id}/accept`, a.accessToken),
      post(`/api/rides/${ride.id}/accept`, b.accessToken),
      post(`/api/rides/${ride.id}/accept`, a.accessToken),
      post(`/api/rides/${ride.id}/accept`, b.accessToken),
    ]);
    const owners = new Set(
      results.filter((r) => r.status === 201).map((r) => r.body.driverId ?? r.body.driver?.id ?? 'x'),
    );
    expect(owners.size).toBe(1);
  });

  it("cannot move or finish another driver's ride", async () => {
    const p = await passenger();
    const a = await driver();
    const thief = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    expect((await post(`/api/rides/${ride.id}/accept`, a.accessToken)).status).toBe(201);

    const moved = await post(`/api/rides/${ride.id}/status`, thief.accessToken, { status: 'DRIVER_ARRIVED' });
    const finished = await post(`/api/rides/${ride.id}/complete`, thief.accessToken);
    expect(moved.status).toBeGreaterThanOrEqual(400);
    expect(finished.status).toBeGreaterThanOrEqual(400);
    const read = await ctx.http.get(`/api/rides/${ride.id}`).set(authHeader(thief.accessToken));
    expect(read.status).toBeGreaterThanOrEqual(400);
  });

  it('cannot skip the trip: accept and complete at once earns no bonus', async () => {
    const p = await passenger();
    const d = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    expect((await post(`/api/rides/${ride.id}/accept`, d.accessToken)).status).toBe(201);

    const skipped = await post(`/api/rides/${ride.id}/complete`, d.accessToken);
    if (skipped.status === 201) {
      const summary = await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(d.accessToken));
      expect(summary.body.due).toBe(0);
    } else {
      expect(skipped.status).toBeGreaterThanOrEqual(400);
    }
  });

  it('a ride finished within a minute earns no bonus', async () => {
    const p = await passenger();
    const d = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    expect((await post(`/api/rides/${ride.id}/accept`, d.accessToken)).status).toBe(201);
    for (const status of [RideStatus.DRIVER_ARRIVED, RideStatus.IN_PROGRESS]) {
      await post(`/api/rides/${ride.id}/status`, d.accessToken, { status });
    }
    await post(`/api/rides/${ride.id}/complete`, d.accessToken);
    const summary = await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(d.accessToken));
    expect(summary.body.due).toBe(0);
  });

  it('pressing complete ten times at once pays once', async () => {
    const p = await passenger();
    const d = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    await driveToInProgress(ride.id, d.accessToken);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => post(`/api/rides/${ride.id}/complete`, d.accessToken)),
    );
    expect(results.filter((r) => r.status === 201).length).toBe(1);
    const bonuses = await ctx.prisma.driverBonus.count();
    expect(bonuses).toBeLessThanOrEqual(1);
  });

  it('cannot order a ride from their own driver account and take it', async () => {
    const d = await driver();
    // The same person adds the passenger role to the same account.
    const sw = await post('/api/auth/roles/switch', d.accessToken, { role: 'PASSENGER' });
    if (sw.status !== 201 && sw.status !== 200) return; // no second role: nothing to abuse
    const passengerToken = sw.body.accessToken ?? d.accessToken;
    const created = await ctx.http
      .post('/api/rides')
      .set(authHeader(passengerToken))
      .send({
        fromAddress: 'A', toAddress: 'B',
        fromLat: 43.3521, fromLng: 77.0405, toLat: 43.1631, toLng: 77.0592,
        estimatedPrice: 3500,
      });
    if (created.status !== 201) return;
    const back = await post('/api/auth/roles/switch', passengerToken, { role: 'DRIVER' });
    const driverToken = back.body.accessToken ?? d.accessToken;
    const accepted = await post(`/api/rides/${created.body.id}/accept`, driverToken);
    expect(accepted.status).toBeGreaterThanOrEqual(400);
  });

  it('withdrawing ten times at once makes one request', async () => {
    const p = await passenger();
    const d = await driver();
    for (let i = 0; i < 2; i++) {
      const ride = await createTaxiRide(ctx.http, p.accessToken);
      await driveToInProgress(ride.id, d.accessToken);
      expect((await post(`/api/rides/${ride.id}/complete`, d.accessToken)).status).toBe(201);
    }
    const due = (await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(d.accessToken))).body.due;
    expect(due).toBeGreaterThan(0);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => post('/api/drivers/promo-payouts/withdraw', d.accessToken)),
    );
    expect(results.filter((r) => r.status === 201).length).toBe(1);
    const payouts = await ctx.prisma.ridePromoPayout.findMany();
    expect(payouts.length).toBe(1);
    expect(Number(payouts[0].amount)).toBe(due);
  });

  it('cannot reach the admin from a driver account', async () => {
    const d = await driver();
    const checks = await Promise.all([
      ctx.http.get('/api/admin/drivers').set(authHeader(d.accessToken)),
      ctx.http.patch('/api/admin/ride-promo').set(authHeader(d.accessToken)).send({ enabled: false }),
      post('/api/admin/ride-promo/payouts', d.accessToken),
      ctx.http.patch(`/api/admin/drivers/x/top-up`).set(authHeader(d.accessToken)).send({ amount: 100000 }),
    ]);
    for (const res of checks) expect([401, 403]).toContain(res.status);
  });

  it('cannot fake a bank callback', async () => {
    const forged = await ctx.http
      .post('/api/payouts/forte/notify')
      .send({ order_id: 'x', status: 'success', amount: 100000 });
    expect(forged.status).not.toBe(500);
    const halyk = await ctx.http
      .post('/api/payouts/halyk/callback')
      .send({ invoiceId: 'x', code: 'ok', amount: 100000 });
    expect(halyk.status).not.toBe(500);
    expect(await ctx.prisma.ridePromoPayout.count()).toBe(0);
  });

  it('cannot send nonsense: negative, huge or text values', async () => {
    const d = await driver();
    const bad = await Promise.all([
      ctx.http.patch('/api/drivers/location').set(authHeader(d.accessToken)).send({ lat: 999, lng: -999 }),
      ctx.http.patch('/api/drivers/location').set(authHeader(d.accessToken)).send({ lat: 'x', lng: null }),
      post('/api/drivers/status', d.accessToken, { isOnline: 'yes please' }),
      post('/api/cargo-orders/driver/nope/offer', d.accessToken, { price: -500 }),
    ]);
    expect(bad.map((r) => r.status)).not.toContain(500);
    expect([400, 422]).toContain(bad[0].status);
  });

  it("cargo: the winner cannot raise the price after being chosen, the loser cannot take the job", async () => {
    const client = await passenger();
    const winner = await driver();
    const loser = await driver();
    for (const d of [winner, loser]) {
      await post('/api/cargo-orders/driver/capability', d.accessToken, { supportsCargo: true, cargoVehicle: 'GAZELLE' });
    }
    const order = await post('/api/cargo-orders', client.accessToken, {
      pickupAddress: 'Абая 12', dropoffAddress: 'Базар', description: 'Шкаф', vehicle: 'GAZELLE', loaders: 0, price: 8000,
    });
    expect(order.status).toBe(201);
    const offer = await post(`/api/cargo-orders/driver/${order.body.id}/offer`, winner.accessToken, { price: 8000 });
    await post(`/api/cargo-orders/driver/${order.body.id}/offer`, loser.accessToken, { price: 9000 });
    expect((await post(`/api/cargo-orders/${order.body.id}/offers/${offer.body.id}/accept`, client.accessToken)).status).toBe(201);

    const raised = await post(`/api/cargo-orders/driver/${order.body.id}/offer`, winner.accessToken, { price: 50000 });
    expect(raised.status).toBeGreaterThanOrEqual(400);
    expect((await post(`/api/cargo-orders/driver/${order.body.id}/start`, loser.accessToken)).status).toBeGreaterThanOrEqual(400);
    expect((await post(`/api/cargo-orders/driver/${order.body.id}/complete`, loser.accessToken)).status).toBeGreaterThanOrEqual(400);
    const saved = await ctx.prisma.cargoOrder.findUniqueOrThrow({ where: { id: order.body.id }, include: { offers: true } });
    const accepted = saved.offers.find((o: any) => o.id === offer.body.id) as any;
    expect(Number(accepted.price)).toBe(8000);
  });

  it("cannot read or write the chat of someone else's ride", async () => {
    const p = await passenger();
    const a = await driver();
    const snoop = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    await post(`/api/rides/${ride.id}/accept`, a.accessToken);
    const read = await ctx.http.get(`/api/chat/messages/${ride.id}`).set(authHeader(snoop.accessToken));
    const write = await post(`/api/chat/send/${ride.id}`, snoop.accessToken, { text: 'Отмени, я ближе' });
    expect(read.status).toBeGreaterThanOrEqual(400);
    expect(write.status).toBeGreaterThanOrEqual(400);
  });

  it('cannot go back from "in progress" to restart the ride clock', async () => {
    const p = await passenger();
    const d = await driver();
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    await driveToInProgress(ride.id, d.accessToken);
    const back = await post(`/api/rides/${ride.id}/status`, d.accessToken, { status: 'DRIVER_ARRIVED' });
    expect(back.status).toBe(400);
  });
});
