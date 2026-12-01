import {
  authHeader,
  buildPhone,
  createE2eApp,
  E2eAppContext,
  makeReadyTaxiDriver,
  resetDatabase,
  resetRedis,
  seedVerifiedUserWithAccessToken,
} from './e2e/helpers';

describe('Cargo with bidding E2E', () => {
  let ctx: E2eAppContext;

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await resetRedis(ctx.redis);
  });

  afterAll(async () => {
    await ctx?.app?.close();
  });

  async function seed() {
    const base = Date.now() % 9000;
    const client = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(base),
      role: 'PASSENGER',
      fullName: 'Cargo Client',
    });
    const cheap = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(base + 1),
      role: 'DRIVER',
      fullName: 'Gazelle Driver',
    });
    const dear = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(base + 2),
      role: 'DRIVER',
      fullName: 'Truck Driver',
    });
    await makeReadyTaxiDriver(ctx.prisma, cheap.user.id, 'Gazelle Driver');
    await makeReadyTaxiDriver(ctx.prisma, dear.user.id, 'Truck Driver');
    return { client, cheap, dear };
  }

  const createOrder = (token: string, price = 8000) =>
    ctx.http.post('/api/cargo-orders').set(authHeader(token)).send({
      pickupAddress: 'Абая 12',
      dropoffAddress: 'Базар',
      description: 'Холодильник и два мешка цемента',
      vehicle: 'GAZELLE',
      loaders: 1,
      price,
    });

  it('runs the whole bid: offers, the client picks one, the job is done', async () => {
    const { client, cheap, dear } = await seed();

    // A driver must say they have a truck before seeing the board.
    const blocked = await ctx.http.get('/api/cargo-orders/driver/open').set(authHeader(cheap.accessToken));
    expect(blocked.status).toBe(403);
    const noVehicle = await ctx.http
      .post('/api/cargo-orders/driver/capability')
      .set(authHeader(cheap.accessToken))
      .send({ supportsCargo: true });
    expect(noVehicle.status).toBe(400);
    for (const [driver, vehicle] of [
      [cheap, 'GAZELLE'],
      [dear, 'TRUCK'],
    ] as const) {
      const res = await ctx.http
        .post('/api/cargo-orders/driver/capability')
        .set(authHeader(driver.accessToken))
        .send({ supportsCargo: true, cargoVehicle: vehicle });
      expect(res.status).toBe(201);
    }

    const created = await createOrder(client.accessToken);
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('OPEN');
    const orderId = created.body.id;

    // One job at a time per client.
    expect((await createOrder(client.accessToken)).status).toBe(409);

    const board = await ctx.http.get('/api/cargo-orders/driver/open').set(authHeader(cheap.accessToken));
    expect(board.status).toBe(200);
    expect(board.body.map((order: any) => order.id)).toEqual([orderId]);
    expect(board.body[0].passenger).toBeUndefined();

    const offerDear = await ctx.http
      .post(`/api/cargo-orders/driver/${orderId}/offer`)
      .set(authHeader(dear.accessToken))
      .send({ price: 12000, comment: 'Есть грузчик' });
    expect(offerDear.status).toBe(201);
    const offerCheap = await ctx.http
      .post(`/api/cargo-orders/driver/${orderId}/offer`)
      .set(authHeader(cheap.accessToken))
      .send({ price: 9000 });
    expect(offerCheap.status).toBe(201);
    // A driver can change their price; it is still one offer.
    const lowered = await ctx.http
      .post(`/api/cargo-orders/driver/${orderId}/offer`)
      .set(authHeader(cheap.accessToken))
      .send({ price: 8500 });
    expect(lowered.status).toBe(201);
    expect(lowered.body.id).toBe(offerCheap.body.id);

    const view = await ctx.http.get(`/api/cargo-orders/${orderId}`).set(authHeader(client.accessToken));
    expect(view.status).toBe(200);
    expect(view.body.offers.map((offer: any) => Number(offer.price))).toEqual([8500, 12000]);
    // No phone numbers before the client chooses.
    expect(JSON.stringify(view.body.offers)).not.toContain(cheap.user.phone);
    expect(view.body.driver).toBeNull();

    // Another client cannot see or take this job.
    const stranger = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone((Date.now() % 9000) + 5),
      role: 'PASSENGER',
      fullName: 'Stranger',
    });
    expect((await ctx.http.get(`/api/cargo-orders/${orderId}`).set(authHeader(stranger.accessToken))).status).toBe(404);

    const accepted = await ctx.http
      .post(`/api/cargo-orders/${orderId}/offers/${offerCheap.body.id}/accept`)
      .set(authHeader(client.accessToken));
    expect(accepted.status).toBe(201);
    expect(accepted.body.status).toBe('ASSIGNED');
    expect(Number(accepted.body.finalPrice)).toBe(8500);
    expect(accepted.body.driver.user.phone).toBe(cheap.user.phone);

    // The job leaves the board; the losing offer is declined.
    const after = await ctx.http.get('/api/cargo-orders/driver/open').set(authHeader(dear.accessToken));
    expect(after.body).toEqual([]);
    const dearOffer = await ctx.prisma.cargoOffer.findUniqueOrThrow({ where: { id: offerDear.body.id } });
    expect(dearOffer.status).toBe('DECLINED');

    const active = await ctx.http.get('/api/cargo-orders/driver/active').set(authHeader(cheap.accessToken));
    expect(active.body.id).toBe(orderId);
    expect(active.body.passenger.user.phone).toBe(client.user.phone);

    // Completing before starting is refused.
    expect(
      (await ctx.http.post(`/api/cargo-orders/driver/${orderId}/complete`).set(authHeader(cheap.accessToken))).status,
    ).toBe(409);
    expect(
      (await ctx.http.post(`/api/cargo-orders/driver/${orderId}/start`).set(authHeader(cheap.accessToken))).status,
    ).toBe(201);
    const done = await ctx.http.post(`/api/cargo-orders/driver/${orderId}/complete`).set(authHeader(cheap.accessToken));
    expect(done.status).toBe(201);
    expect(done.body.status).toBe('COMPLETED');

    const mine = await ctx.http.get('/api/cargo-orders/my').set(authHeader(client.accessToken));
    expect(mine.body.active).toBeNull();
    expect(mine.body.history[0].id).toBe(orderId);
  });

  it('puts the job back on the board when the chosen driver backs out', async () => {
    const { client, cheap, dear } = await seed();
    for (const driver of [cheap, dear]) {
      await ctx.http
        .post('/api/cargo-orders/driver/capability')
        .set(authHeader(driver.accessToken))
        .send({ supportsCargo: true, cargoVehicle: 'GAZELLE' });
    }
    const orderId = (await createOrder(client.accessToken)).body.id;
    const first = await ctx.http
      .post(`/api/cargo-orders/driver/${orderId}/offer`)
      .set(authHeader(cheap.accessToken))
      .send({ price: 8000 });
    const second = await ctx.http
      .post(`/api/cargo-orders/driver/${orderId}/offer`)
      .set(authHeader(dear.accessToken))
      .send({ price: 9000 });
    await ctx.http
      .post(`/api/cargo-orders/${orderId}/offers/${first.body.id}/accept`)
      .set(authHeader(client.accessToken));

    const backOut = await ctx.http.post(`/api/cargo-orders/driver/${orderId}/cancel`).set(authHeader(cheap.accessToken));
    expect(backOut.status).toBe(201);

    const view = await ctx.http.get(`/api/cargo-orders/${orderId}`).set(authHeader(client.accessToken));
    expect(view.body.status).toBe('OPEN');
    expect(view.body.driver).toBeNull();
    // The other driver's offer stands again, so the client can just pick it.
    expect(view.body.offers.map((offer: any) => offer.id)).toEqual([second.body.id]);
    const repick = await ctx.http
      .post(`/api/cargo-orders/${orderId}/offers/${second.body.id}/accept`)
      .set(authHeader(client.accessToken));
    expect(repick.status).toBe(201);

    // The client can still cancel before the work starts.
    const cancel = await ctx.http.post(`/api/cargo-orders/${orderId}/cancel`).set(authHeader(client.accessToken));
    expect(cancel.status).toBe(201);
    expect(cancel.body.status).toBe('CANCELED');
  });

  it('keeps an order cancelled when the client and the driver cancel at the same moment', async () => {
    const { client, cheap } = await seed();
    await ctx.http
      .post('/api/cargo-orders/driver/capability')
      .set(authHeader(cheap.accessToken))
      .send({ supportsCargo: true, cargoVehicle: 'GAZELLE' });
    for (let round = 0; round < 5; round++) {
      const orderId = (await createOrder(client.accessToken)).body.id;
      const offer = await ctx.http
        .post(`/api/cargo-orders/driver/${orderId}/offer`)
        .set(authHeader(cheap.accessToken))
        .send({ price: 8000 });
      await ctx.http
        .post(`/api/cargo-orders/${orderId}/offers/${offer.body.id}/accept`)
        .set(authHeader(client.accessToken));

      const [byClient] = await Promise.all([
        ctx.http.post(`/api/cargo-orders/${orderId}/cancel`).set(authHeader(client.accessToken)),
        ctx.http.post(`/api/cargo-orders/driver/${orderId}/cancel`).set(authHeader(cheap.accessToken)),
      ]);
      const order = await ctx.prisma.cargoOrder.findUniqueOrThrow({ where: { id: orderId } });
      if (byClient.status === 201) {
        expect(order.status).toBe('CANCELED');
      }
      if (order.status === 'OPEN') {
        await ctx.http.post(`/api/cargo-orders/${orderId}/cancel`).set(authHeader(client.accessToken));
      }
    }
  });

  it('refuses an offer on a job that is no longer open', async () => {
    const { client, cheap } = await seed();
    await ctx.http
      .post('/api/cargo-orders/driver/capability')
      .set(authHeader(cheap.accessToken))
      .send({ supportsCargo: true, cargoVehicle: 'PICKUP' });
    const orderId = (await createOrder(client.accessToken)).body.id;
    await ctx.http.post(`/api/cargo-orders/${orderId}/cancel`).set(authHeader(client.accessToken));
    const late = await ctx.http
      .post(`/api/cargo-orders/driver/${orderId}/offer`)
      .set(authHeader(cheap.accessToken))
      .send({ price: 7000 });
    expect(late.status).toBe(409);
  });
});
