import { NotificationsQueueService } from '../src/notifications/notifications-queue.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import {
  authHeader,
  buildPhone,
  createE2eApp,
  E2eAppContext,
  makeReadyTaxiDriver,
  resetDatabase,
  resetRedis,
  seedVerifiedUserWithAccessToken,
  waitForCondition,
} from './e2e/helpers';

describe('Server texts in the reader\'s language', () => {
  let ctx: E2eAppContext;

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await resetRedis(ctx.redis);
    await ctx.prisma.driverBonusSettings.create({ data: { id: 'driver-bonus', minWithdrawal: 2000 } });
  });

  afterAll(async () => {
    await ctx?.app?.close();
  });

  it('answers errors in Kazakh and sends later pushes in Kazakh too', async () => {
    const driver = await seedVerifiedUserWithAccessToken(ctx.app, {
      phone: buildPhone(Date.now() % 9000),
      role: 'DRIVER',
      fullName: 'Ерлан',
    });
    await makeReadyTaxiDriver(ctx.prisma, driver.user.id, 'Ерлан');

    const ru = await ctx.http.post('/api/drivers/promo-payouts/withdraw').set(authHeader(driver.accessToken));
    expect(ru.status).toBe(400);
    expect(ru.body.message).toBe('Вывести можно от 2000 ₸');

    const kk = await ctx.http
      .post('/api/drivers/promo-payouts/withdraw')
      .set(authHeader(driver.accessToken))
      .set('X-Lang', 'kk');
    expect(kk.status).toBe(400);
    expect(kk.body.message).toBe('2000 ₸-ден бастап шығаруға болады');

    await waitForCondition(async () => {
      const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: driver.user.id } });
      return user.language === 'kk';
    });

    await ctx.prisma.user.update({ where: { id: driver.user.id }, data: { pushToken: 'ExponentPushToken[lang]' } });
    const queue = ctx.app.get(NotificationsQueueService);
    const sent = jest.spyOn(queue, 'enqueuePush').mockResolvedValue(undefined as any);
    await ctx.app.get(NotificationsService).sendPush('ExponentPushToken[lang]', {
      title: 'Поездка завершена',
      body: 'Спасибо за поездку! Ждем вас снова.',
    });
    expect(sent).toHaveBeenCalledWith('ExponentPushToken[lang]', {
      title: 'Сапар аяқталды',
      body: 'Сапарыңызға рахмет! Тағы күтеміз.',
    });

    // Back to Russian when the app switches back.
    await ctx.http.get('/api/drivers/promo-payouts').set(authHeader(driver.accessToken)).set('X-Lang', 'ru');
    await waitForCondition(async () => {
      const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: driver.user.id } });
      return user.language === 'ru';
    });
    sent.mockRestore();
  });
});
