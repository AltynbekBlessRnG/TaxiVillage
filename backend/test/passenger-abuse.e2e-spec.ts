import { Prisma, RideStatus } from '@prisma/client';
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

/**
 * A passenger who wants more than they paid for, or wants to annoy others.
 * Each test is one trick; the system must refuse it or make it pointless.
 */
describe('Passengers trying to cheat (E2E)', () => {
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
  });

  afterAll(async () => {
    await ctx?.app?.close();
  });

  async function user(role: 'PASSENGER' | 'DRIVER' | 'MERCHANT') {
    seq += 1;
    const u = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(3000 + seq),
      role,
      fullName: `${role} ${seq}`,
    });
    if (role === 'DRIVER') await makeReadyTaxiDriver(ctx.prisma, u.user.id, `Driver ${seq}`);
    return u;
  }

  const post = (url: string, token: string, body: any = {}) =>
    ctx.http.post(url).set(authHeader(token)).send(body);

  const rideBody = (extra: any = {}) => ({
    fromAddress: 'Абая 1', toAddress: 'Базар',
    fromLat: 46.17, fromLng: 80.94, toLat: 46.19, toLng: 80.96,
    estimatedPrice: 800, ...extra,
  });

  async function finish(rideId: string, driverToken: string) {
    await post(`/api/rides/${rideId}/accept`, driverToken);
    for (const status of [RideStatus.DRIVER_ARRIVED, RideStatus.IN_PROGRESS]) {
      await post(`/api/rides/${rideId}/status`, driverToken, { status });
    }
    await ctx.prisma.ride.update({ where: { id: rideId }, data: { startedAt: new Date(Date.now() - 10 * 60_000) } });
    expect((await post(`/api/rides/${rideId}/complete`, driverToken)).status).toBe(201);
  }

  it('cannot order five taxis at once', async () => {
    const p = await user('PASSENGER');
    await user('DRIVER');
    const results = await Promise.all(Array.from({ length: 5 }, () => post('/api/rides', p.accessToken, rideBody())));
    expect(results.map((r) => r.status)).not.toContain(500);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await ctx.prisma.ride.count({ where: { status: { notIn: ['CANCELED', 'COMPLETED'] } } })).toBe(1);
  });

  it('cannot keep a free ride by cancelling and ordering again', async () => {
    const p = await user('PASSENGER');
    const d = await user('DRIVER');
    const first = await createTaxiRide(ctx.http, p.accessToken);
    await finish(first.id, d.accessToken);

    // The second ride is free. Cancel it and order again, three times.
    for (let i = 0; i < 3; i++) {
      const free = await post('/api/rides', p.accessToken, rideBody());
      expect(free.body.promoState).toBe('FREE');
      expect((await post(`/api/rides/${free.body.id}/cancel`, p.accessToken)).status).toBe(201);
    }
    // Still exactly one free ride owed, not three.
    const status = await ctx.http.get('/api/promo/free-rides').set(authHeader(p.accessToken));
    expect(status.body.nextFree).toBe(true);
    const free = await post('/api/rides', p.accessToken, rideBody());
    await finish(free.body.id, d.accessToken);
    const again = await post('/api/rides', p.accessToken, rideBody());
    expect(again.body.promoState).toBeNull();
  });

  it('a free ride with a huge price pays the driver no more than the promo limit', async () => {
    const p = await user('PASSENGER');
    const d = await user('DRIVER');
    const first = await createTaxiRide(ctx.http, p.accessToken);
    await finish(first.id, d.accessToken);
    const free = await post('/api/rides', p.accessToken, rideBody({ estimatedPrice: 900000 }));
    expect([201, 400]).toContain(free.status);
    if (free.status !== 201) return;
    await finish(free.body.id, d.accessToken);
    const saved = await ctx.prisma.ride.findUniqueOrThrow({ where: { id: free.body.id } });
    expect(Number(saved.promoDiscount)).toBeLessThanOrEqual(500);
  });

  it('cannot send a ride with nonsense numbers', async () => {
    const p = await user('PASSENGER');
    const bad = await Promise.all([
      post('/api/rides', p.accessToken, rideBody({ estimatedPrice: -100 })),
      post('/api/rides', p.accessToken, rideBody({ fromLat: 999, fromLng: -999 })),
      post('/api/rides', p.accessToken, rideBody({ estimatedPrice: 1e15 })),
      post('/api/rides/estimate', p.accessToken, rideBody({ toLat: 'abc' })),
      post('/api/rides', p.accessToken, rideBody({ stops: [{ lat: 999, lng: 'x' }, 'junk', null] })),
    ]);
    expect(bad.map((r) => r.status)).not.toContain(500);
    expect(bad[0].status).toBe(400);
    expect(bad[1].status).toBe(400);
  });

  it("cannot cancel, re-price, read or rate someone else's ride", async () => {
    const owner = await user('PASSENGER');
    const other = await user('PASSENGER');
    const d = await user('DRIVER');
    const ride = await createTaxiRide(ctx.http, owner.accessToken);
    const results = [
      await post(`/api/rides/${ride.id}/cancel`, other.accessToken),
      await post(`/api/rides/${ride.id}/price`, other.accessToken, { estimatedPrice: 100 }),
      await ctx.http.get(`/api/rides/${ride.id}`).set(authHeader(other.accessToken)),
    ];
    for (const res of results) expect(res.status).toBeGreaterThanOrEqual(400);
    await finish(ride.id, d.accessToken);
    expect((await post(`/api/rides/${ride.id}/rate`, other.accessToken, { stars: 1 })).status).toBeGreaterThanOrEqual(400);
  });

  it('rates a ride once, and only a finished one', async () => {
    const p = await user('PASSENGER');
    const d = await user('DRIVER');
    const ride = await createTaxiRide(ctx.http, p.accessToken);
    expect((await post(`/api/rides/${ride.id}/rate`, p.accessToken, { stars: 1 })).status).toBeGreaterThanOrEqual(400);
    await finish(ride.id, d.accessToken);
    const many = await Promise.all(
      Array.from({ length: 5 }, () => post(`/api/rides/${ride.id}/rate`, p.accessToken, { stars: 1 })),
    );
    expect(many.map((r) => r.status)).not.toContain(500);
    expect(many.filter((r) => r.status === 201).length).toBeLessThanOrEqual(1);
    const bad = await post(`/api/rides/${ride.id}/rate`, p.accessToken, { stars: 50 });
    expect(bad.status).toBe(400);
  });

  describe('food', () => {
    async function cafe() {
      const m = await user('MERCHANT');
      const merchant = await ctx.prisma.merchant.findUniqueOrThrow({ where: { userId: m.user.id } });
      await ctx.prisma.merchant.update({
        where: { id: merchant.id },
        data: { name: 'Cafe', isOpen: true, verificationStatus: 'VERIFIED', deliveryFee: new Prisma.Decimal(500) },
      });
      const category = await ctx.prisma.menuCategory.create({ data: { merchantId: merchant.id, name: 'Еда', sortOrder: 0 } });
      const item = await ctx.prisma.menuItem.create({
        data: { categoryId: category.id, name: 'Плов', price: new Prisma.Decimal(2500), isAvailable: true, sortOrder: 0 },
      });
      return { m, merchant, item };
    }
    const order = (token: string, merchantId: string, items: any[], extra: any = {}) =>
      post('/api/food-orders', token, {
        merchantId, deliveryAddress: 'Абая 1', items, paymentMethod: 'CASH', ...extra,
      });

    it('the price comes from the menu, not from the phone', async () => {
      const { merchant, item } = await cafe();
      const p = await user('PASSENGER');
      // Extra price fields are refused outright...
      const forged = await order(p.accessToken, merchant.id, [{ menuItemId: item.id, qty: 2, price: 1 }], { totalPrice: 1, subtotal: 1 });
      expect(forged.status).toBe(400);
      // ...and an honest order is priced from the menu.
      const res = await order(p.accessToken, merchant.id, [{ menuItemId: item.id, qty: 2 }]);
      expect(res.status).toBe(201);
      const saved = await ctx.prisma.foodOrder.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(Number(saved.subtotal)).toBe(5000);
      expect(Number(saved.totalPrice)).toBe(5500);
    });

    it('cannot order a million portions, zero, or a dish from another cafe', async () => {
      const a = await cafe();
      const b = await cafe();
      const p = await user('PASSENGER');
      const bad = await Promise.all([
        order(p.accessToken, a.merchant.id, [{ menuItemId: a.item.id, qty: 100000000 }]),
        order(p.accessToken, a.merchant.id, [{ menuItemId: a.item.id, qty: 0 }]),
        order(p.accessToken, a.merchant.id, []),
        order(p.accessToken, a.merchant.id, [{ menuItemId: b.item.id, qty: 1 }]),
      ]);
      expect(bad.map((r) => r.status)).not.toContain(500);
      for (const res of bad) expect(res.status).toBeGreaterThanOrEqual(400);
    });

    it('a one-per-person promo code works once even when sent five times at once', async () => {
      const { merchant, item } = await cafe();
      const p = await user('PASSENGER');
      await ctx.prisma.promoCode.create({
        data: { code: 'FIRST', merchantId: merchant.id, discountType: 'FIXED' as any, discountValue: new Prisma.Decimal(1000), perUserLimit: 1 },
      });
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          order(p.accessToken, merchant.id, [{ menuItemId: item.id, qty: 1 }], { promoCode: 'FIRST' }),
        ),
      );
      expect(results.map((r) => r.status)).not.toContain(500);
      expect(await ctx.prisma.promoCodeRedemption.count()).toBe(1);
    });

    it("cannot move a cafe's order status as a passenger", async () => {
      const { merchant, item } = await cafe();
      const p = await user('PASSENGER');
      const res = await order(p.accessToken, merchant.id, [{ menuItemId: item.id, qty: 1 }]);
      const moved = await post(`/api/food-orders/${res.body.id}/status`, p.accessToken, { status: 'DELIVERED' });
      expect([401, 403]).toContain(moved.status);
    });
  });
});
