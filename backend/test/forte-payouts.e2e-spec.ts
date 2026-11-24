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

/**
 * A fake ForteBank: binding a card, paying out to its token, and the status
 * service, all answered in memory so the money logic can be driven exactly.
 */
type FakeTx = { uid: string; tracking_id: string; amount: number; status: string; type: string };
const bank = {
  payouts: [] as FakeTx[],
  payoutCalls: 0,
  nextPayout: 'successful' as 'successful' | 'failed' | 'timeout' | 'refused',
  bindStatus: 'successful' as 'successful' | 'failed',
};

const realFetch = global.fetch;
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
async function fakeFetch(input: any, init?: any): Promise<Response> {
  const url = String(input);
  if (!url.includes('fortebank.com')) return realFetch(input, init);
  const method = init?.method ?? 'GET';
  if (url.endsWith('/ctp/api/checkouts') && method === 'POST') {
    return json({ checkout: { token: 'chk-1', redirect_url: 'https://securepayments.fortebank.com/v2/checkout?token=chk-1' } });
  }
  if (url.includes('/ctp/api/checkouts/chk-1')) {
    return json({
      checkout: {
        status: bank.bindStatus,
        gateway_response: { authorization: { uid: 'auth-1', status: bank.bindStatus, message: 'declined' } },
      },
    });
  }
  if (url.endsWith('/transactions/auth-1')) {
    return json({ transaction: { uid: 'auth-1', status: 'successful', credit_card: { token: 'card-tok', last_4: '1234', brand: 'visa' } } });
  }
  if (url.endsWith('/transactions/payouts')) {
    bank.payoutCalls += 1;
    const req = JSON.parse(init.body).request;
    expect(req.recipient_credit_card).toEqual({ token: 'card-tok' });
    expect(req.currency).toBe('KZT');
    if (bank.nextPayout === 'timeout') {
      // The bank got it and paid, but the answer never came back.
      bank.payouts.push({ uid: `p-${bank.payouts.length}`, tracking_id: req.tracking_id, amount: req.amount, status: 'successful', type: 'payout' });
      throw new Error('aborted');
    }
    if (bank.nextPayout === 'refused') {
      return json({ message: 'Не найдена успешная родительская транзакция', code: 'E.1027' }, 422);
    }
    const tx = { uid: `p-${bank.payouts.length}`, tracking_id: req.tracking_id, amount: req.amount, status: bank.nextPayout, type: 'payout' };
    bank.payouts.push(tx);
    return json({ transaction: { ...tx, message: tx.status === 'failed' ? 'Insufficient funds' : 'ok' } });
  }
  const byTracking = url.match(/\/v2\/transactions\/tracking_id\/(.+)$/);
  if (byTracking) {
    const id = decodeURIComponent(byTracking[1]);
    const found = bank.payouts.filter((tx) => tx.tracking_id === id);
    return found.length ? json({ transactions: found }) : json({ message: 'not found' }, 404);
  }
  throw new Error(`unexpected Forte call ${method} ${url}`);
}

describe('Withdrawals to a card bound at ForteBank', () => {
  let ctx: E2eAppContext;

  beforeAll(async () => {
    process.env.FORTE_SHOP_ID = '123';
    process.env.FORTE_SECRET_KEY = 'secret';
    process.env.FORTE_TEST = 'true';
    (global as any).fetch = fakeFetch;
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await resetRedis(ctx.redis);
    bank.payouts = [];
    bank.payoutCalls = 0;
    bank.nextPayout = 'successful';
    bank.bindStatus = 'successful';
    await ctx.prisma.driverBonusSettings.create({ data: { id: 'driver-bonus', minWithdrawal: 2000 } });
  });

  afterAll(async () => {
    (global as any).fetch = realFetch;
    delete process.env.FORTE_SHOP_ID;
    delete process.env.FORTE_SECRET_KEY;
    delete process.env.FORTE_TEST;
    await ctx?.app?.close();
  });

  async function driverWithEarnings(amount = 3700) {
    const base = Date.now() % 9000;
    const driver = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(base),
      role: 'DRIVER',
      fullName: 'Ерлан Сапаров',
    });
    await makeReadyTaxiDriver(ctx.prisma, driver.user.id, 'Сапаров Ерлан');
    const profile = await ctx.prisma.driverProfile.findUniqueOrThrow({ where: { userId: driver.user.id } });
    await ctx.prisma.driverBonus.create({ data: { key: `daily:${profile.id}:x`, driverId: profile.id, amount, kind: 'DAILY_TARGET' } });
    return driver;
  }

  const bindCard = async (token: string) => {
    const start = await ctx.http.post('/api/drivers/payout-card/bind').set(authHeader(token));
    expect(start.status).toBe(201);
    expect(start.body.url).toContain('fortebank.com');
    return ctx.http.post('/api/drivers/payout-card/bind/finish').set(authHeader(token));
  };

  it('binds a card once, then a withdrawal pays out to it in one tap', async () => {
    const driver = await driverWithEarnings();

    const summary = await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(driver.accessToken));
    expect(summary.body.withdrawal).toMatchObject({ online: true, method: 'card', card: null });

    const bound = await bindCard(driver.accessToken);
    expect(bound.body).toMatchObject({ state: 'BOUND', card: { last4: '1234' } });
    // The card number is never stored, only the bank's token.
    const row = await ctx.prisma.driverPayoutCard.findFirstOrThrow();
    expect(row).toMatchObject({ token: 'card-tok', last4: '1234', pendingCheckout: null });

    await ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken)).expect(201);
    const paid = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(paid.body).toMatchObject({ state: 'PAID', amount: 3700, cardMask: '•••• 1234' });
    expect(bank.payouts[0].amount).toBe(370000); // tiyn

    const payout = await ctx.prisma.ridePromoPayout.findFirstOrThrow();
    expect(payout).toMatchObject({ status: 'PAID', provider: 'forte', providerStatus: 'PAID' });

    // Tapping again sends nothing more.
    const again = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(again.status).toBe(400);
    expect(bank.payoutCalls).toBe(1);
  });

  it('never pays twice when the bank paid but its answer was lost', async () => {
    const driver = await driverWithEarnings();
    await bindCard(driver.accessToken);
    await ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken)).expect(201);

    bank.nextPayout = 'timeout';
    const first = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(first.body.state).toBe('PENDING');

    // The driver taps again: we ask the bank first and find it was paid.
    bank.nextPayout = 'successful';
    const second = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(second.body.state).toBe('PAID');
    expect(bank.payoutCalls).toBe(1);
    const payout = await ctx.prisma.ridePromoPayout.findFirstOrThrow();
    expect(payout.status).toBe('PAID');

    // The office cannot reject it by hand afterwards.
    const admin = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone((Date.now() % 9000) + 7),
      role: 'ADMIN',
      fullName: 'Office',
    });
    const reject = await ctx.http
      .post(`/api/admin/ride-promo/payouts/${payout.id}/reject`)
      .set(authHeader(admin.accessToken))
      .send({});
    expect(reject.status).toBe(409);
    expect((await ctx.prisma.ridePromoPayout.findFirstOrThrow()).status).toBe('PAID');
  });

  it('a declined payout keeps the money earned and can be retried', async () => {
    const driver = await driverWithEarnings();
    await bindCard(driver.accessToken);
    await ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken)).expect(201);

    bank.nextPayout = 'failed';
    const failed = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(failed.body).toMatchObject({ state: 'FAILED', reason: 'Insufficient funds' });
    expect((await ctx.prisma.ridePromoPayout.findFirstOrThrow()).status).toBe('REQUESTED');

    bank.nextPayout = 'refused';
    const refused = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(refused.body.state).toBe('FAILED');
    expect(refused.body.reason).toContain('родительская');

    bank.nextPayout = 'successful';
    const retry = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(retry.body.state).toBe('PAID');
    // Every attempt used its own tracking id; only one was successful.
    const ids = new Set(bank.payouts.map((tx) => tx.tracking_id));
    expect(ids.size).toBe(bank.payouts.length);
    expect(bank.payouts.filter((tx) => tx.status === 'successful')).toHaveLength(1);
  });

  it('a card the bank declined is not saved', async () => {
    const driver = await driverWithEarnings();
    bank.bindStatus = 'failed';
    const bound = await bindCard(driver.accessToken);
    expect(bound.body.state).toBe('FAILED');
    const row = await ctx.prisma.driverPayoutCard.findFirstOrThrow();
    expect(row.token).toBeNull();
    const withdraw = await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    expect(withdraw.status).toBe(400);
  });

  it('ten withdraw taps at once pay out once', async () => {
    const driver = await driverWithEarnings(3700);
    await bindCard(driver.accessToken);
    await ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken)).expect(201);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken)),
      ),
    );
    expect(results.map((r) => r.status)).not.toContain(500);
    expect(bank.payoutCalls).toBe(1);
    expect(bank.payouts.reduce((sum, tx) => sum + tx.amount, 0)).toBe(3700 * 100);
    const payouts = await ctx.prisma.ridePromoPayout.findMany();
    expect(payouts).toHaveLength(1);
  });

  it('a forged "bank paid" notice changes nothing', async () => {
    const driver = await driverWithEarnings(3700);
    await bindCard(driver.accessToken);
    bank.nextPayout = 'failed';
    await ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken)).expect(201);
    await ctx.http.post('/api/drivers/promo-payouts/card-withdraw').set(authHeader(driver.accessToken));
    const before = await ctx.prisma.ridePromoPayout.findMany();
    const forged = await ctx.http.post('/api/payouts/forte/notify').send({
      transaction: { uid: 'p-0', tracking_id: before[0]?.id ?? 'x', status: 'successful', type: 'payout' },
    });
    expect(forged.status).not.toBe(500);
    const after = await ctx.prisma.ridePromoPayout.findMany();
    expect(after.map((p) => p.status)).toEqual(before.map((p) => p.status));
  });
});
