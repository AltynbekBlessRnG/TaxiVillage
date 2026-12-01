import { createE2eApp, E2eAppContext, resetDatabase, resetRedis } from './e2e/helpers';

/** A fake Mobizon that records every SMS it was asked to send. */
const sent: Array<{ recipient: string; text: string }> = [];
let mobizonDown = false;
const realFetch = global.fetch;
async function fakeFetch(input: any, init?: any): Promise<Response> {
  const url = String(input);
  if (!url.includes('mobizon.kz')) return realFetch(input, init);
  if (mobizonDown) return new Response(JSON.stringify({ code: 2, message: 'no money' }), { status: 200 });
  expect(url).toContain('apiKey=test-key');
  const form = new URLSearchParams(String(init.body));
  sent.push({ recipient: form.get('recipient')!, text: form.get('text')! });
  return new Response(JSON.stringify({ code: 0, data: { messageId: String(sent.length) } }), { status: 200 });
}

describe('Login with a code by SMS', () => {
  let ctx: E2eAppContext;

  beforeAll(async () => {
    process.env.MOBIZON_API_KEY = 'test-key';
    process.env.SMS_PER_PHONE_HOURLY = '2';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'hook-secret';
    (global as any).fetch = fakeFetch;
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await resetRedis(ctx.redis);
    sent.length = 0;
    mobizonDown = false;
  });

  afterAll(async () => {
    (global as any).fetch = realFetch;
    delete process.env.MOBIZON_API_KEY;
    delete process.env.SMS_PER_PHONE_HOURLY;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    await ctx?.app?.close();
  });

  const start = (phone: string, extra: object = {}, lang = 'ru') =>
    ctx.http.post('/api/auth/phone/start').set('X-Lang', lang).send({ phone, ...extra });

  it('signs a new passenger up with the code from the SMS', async () => {
    const res = await start('+77015550101', { fullName: 'Айгерим' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ flow: 'REGISTER', sms: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].recipient).toBe('77015550101');
    const code = sent[0].text.match(/\d{6}/)![0];

    const wrong = await ctx.http.post('/api/auth/verify-code').send({ sessionId: res.body.sessionId, code: '000000' });
    expect(wrong.status).toBe(400);
    const ok = await ctx.http.post('/api/auth/verify-code').send({ sessionId: res.body.sessionId, code });
    expect(ok.status).toBe(201);
    const done = await ctx.http.post('/api/auth/register/complete').send({ verificationToken: ok.body.verificationToken });
    expect(done.status).toBe(201);
    expect(done.body.accessToken).toBeTruthy();
  });

  it('writes the SMS in Kazakh, waits between sends and stops at the hourly limit', async () => {
    const first = await start('+77015550102', { fullName: 'Ерлан' }, 'kk');
    expect(sent[0].text).toContain('кіру коды');

    const tooSoon = await ctx.http
      .post('/api/auth/otp/resend')
      .set('X-Lang', 'kk')
      .send({ sessionId: first.body.sessionId });
    expect(tooSoon.status).toBe(400);
    expect(tooSoon.body.message).toMatch(/сек\. күтіңіз/);
    expect(sent).toHaveLength(1);

    // Pretend the pause has passed.
    await ctx.prisma.smsSend.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60_000) } });
    const second = await ctx.http.post('/api/auth/otp/resend').send({ sessionId: first.body.sessionId });
    expect(second.body.sms).toBe(true);
    expect(sent).toHaveLength(2);

    // Two an hour in this test: the third goes to Telegram instead.
    await ctx.prisma.smsSend.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60_000) } });
    const third = await ctx.http.post('/api/auth/otp/resend').send({ sessionId: first.body.sessionId });
    expect(third.status).toBe(201);
    expect(third.body.sms).toBe(false);
    expect(sent).toHaveLength(2);
  });

  it('falls back to Telegram when Mobizon fails or the number is not Kazakh', async () => {
    mobizonDown = true;
    const down = await start('+77015550103', { fullName: 'Марат' });
    expect(down.status).toBe(201);
    expect(down.body.sms).toBe(false);
    expect(await ctx.prisma.smsSend.findFirst()).toMatchObject({ ok: false });

    mobizonDown = false;
    const foreign = await start('+79161234567', { fullName: 'Иван' });
    expect(foreign.body.sms).toBe(false);
    expect(sent).toHaveLength(0);
  });
  const telegram = (message: object) =>
    ctx.http
      .post('/api/auth/telegram/webhook')
      .set('x-telegram-bot-api-secret-token', 'hook-secret')
      .send({ message: { chat: { id: 555 }, from: { id: 777 }, ...message } });

  it('does not let a stranger in with someone else\'s number sent as a contact card', async () => {
    const victim = await start('+77015550104', { fullName: 'Жертва' });
    await ctx.http.post('/api/auth/register/complete').send({
      verificationToken: (
        await ctx.http.post('/api/auth/verify-code').send({
          sessionId: victim.body.sessionId,
          code: sent[0].text.match(/\d{6}/)![0],
        })
      ).body.verificationToken,
    });
    await ctx.prisma.smsSend.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60_000) } });

    const login = await start('+77015550104');
    expect(login.body.flow).toBe('LOGIN');
    await telegram({ text: `/start otp_${login.body.sessionId}` });

    // A phone-book card: no user_id, or somebody else's.
    for (const contact of [
      { phone_number: '77015550104' },
      { phone_number: '77015550104', user_id: 999 },
    ]) {
      await telegram({ contact });
      const status = await ctx.http.post('/api/auth/verification-status').send({ sessionId: login.body.sessionId });
      expect(status.body.verified).toBe(false);
    }

    // The "share my number" button carries the sender's own id.
    await telegram({ contact: { phone_number: '77015550104', user_id: 777 } });
    const status = await ctx.http.post('/api/auth/verification-status').send({ sessionId: login.body.sessionId });
    expect(status.body.verified).toBe(true);
  });

  it('keeps the code already sent working when the person asks again too soon', async () => {
    const first = await start('+77015550105', { fullName: 'Дана' });
    const code = sent[0].text.match(/\d{6}/)![0];

    const again = await start('+77015550105', { fullName: 'Дана' });
    expect(again.status).toBe(400);
    expect(again.body.message).toMatch(/Подождите/);

    const ok = await ctx.http.post('/api/auth/verify-code').send({ sessionId: first.body.sessionId, code });
    expect(ok.status).toBe(201);
  });
});
