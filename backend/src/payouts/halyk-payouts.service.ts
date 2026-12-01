import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PromoPayoutStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RidePromoService } from '../ride-promo/ride-promo.service';
import { HalykEpayClient, type HalykPayoutState } from './halyk-epay.client';

/** How often payouts Halyk has not confirmed yet are asked about again. */
const SWEEP_MS = 3 * 60 * 1000;
/**
 * Halyk's payout tokens live 20 minutes. Within that, a retry must use the
 * same invoice number; after it, a new number cannot be paid by an old page.
 */
const INVOICE_REUSE_MS = 25 * 60 * 1000;

export type DriverPayoutState = {
  state: 'PAID' | 'FAILED' | 'PENDING' | 'NOT_STARTED';
  amount: number;
  cardMask: string | null;
  reason: string | null;
};

/**
 * Drivers withdraw what they earned through Halyk ePay without anyone at the
 * office: the withdrawal request is reserved as before, then the driver
 * opens Halyk's payout page, types their card there, and the money leaves
 * the company card. Whether it went is only ever taken from Halyk's status
 * service, never from what a callback or the app says.
 */
@Injectable()
export class HalykPayoutsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HalykPayoutsService.name);
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly halyk: HalykEpayClient,
    private readonly ridePromo: RidePromoService,
  ) {}

  onModuleInit() {
    if (!this.halyk.enabled || process.env.NODE_ENV === 'test') {
      return;
    }
    this.sweepTimer = setInterval(() => {
      this.sweep().catch((error) => this.logger.warn(`payout sweep failed: ${String(error)}`));
    }, SWEEP_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  get enabled() {
    return this.halyk.enabled;
  }

  get mode() {
    return this.halyk.mode;
  }

  /**
   * The page the app opens in a web view: it loads Halyk's script and hands
   * it a one-time token for exactly this payout's amount.
   */
  async payoutPage(driverUserId: string, baseUrl: string): Promise<string> {
    const payout = await this.pendingPayoutFor(driverUserId);
    if (payout.provider === 'forte') {
      throw new ConflictException('Эта заявка выплачивается через ForteBank');
    }

    if (payout.providerInvoiceId) {
      const state = await this.settle(payout.id);
      if (state.state === 'PAID') {
        return resultPage('Деньги уже отправлены', 'Эта заявка уже выплачена. Вернитесь в приложение.');
      }
      if (state.state === 'PENDING') {
        return resultPage('Выплата обрабатывается', 'Halyk ещё проводит прошлую попытку. Проверьте через пару минут.');
      }
    }

    // One live invoice number per payout. Halyk pays a number at most once,
    // so retries reuse it while a token issued for it may still be alive;
    // a fresh number would let a second, older page pay the same money
    // again. Once those tokens have expired, a new number is safe.
    const fresh = await this.prisma.ridePromoPayout.findUniqueOrThrow({ where: { id: payout.id } });
    const startedAt = fresh.providerStartedAt?.getTime() ?? 0;
    let invoiceId = fresh.providerInvoiceId;
    if (!invoiceId || Date.now() - startedAt > INVOICE_REUSE_MS) {
      invoiceId = await this.nextInvoiceId();
      await this.prisma.ridePromoPayout.update({
        where: { id: payout.id },
        data: {
          provider: 'halyk',
          providerInvoiceId: invoiceId,
          providerStartedAt: new Date(),
          providerStatus: null,
          providerReason: null,
        },
      });
    }

    const amount = Math.round(Number(payout.amount));
    const auth = await this.halyk.payoutToken({
      invoiceId,
      amount,
      postLink: `${baseUrl}/api/payouts/halyk/callback`,
      failurePostLink: `${baseUrl}/api/payouts/halyk/callback`,
    });

    const paymentObject = {
      invoiceId,
      backLink: `${baseUrl}/api/payouts/halyk/return?result=ok`,
      failureBackLink: `${baseUrl}/api/payouts/halyk/return?result=fail`,
      postLink: `${baseUrl}/api/payouts/halyk/callback`,
      failurePostLink: `${baseUrl}/api/payouts/halyk/callback`,
      language: 'rus',
      description: 'Vyvod zarabotka Zhetysu Go',
      accountId: payout.driverId,
      terminal: this.halyk.terminal,
      amount,
      currency: 'KZT',
      auth,
    };
    return payoutPage(this.halyk.scriptUrl, paymentObject, amount);
  }

  /** The app asks after the page closes; the answer comes from Halyk. */
  async checkForDriver(driverUserId: string): Promise<DriverPayoutState> {
    const driver = await this.prisma.driverProfile.findUnique({ where: { userId: driverUserId }, select: { id: true } });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }
    const payout = await this.prisma.ridePromoPayout.findFirst({
      where: { driverId: driver.id, providerInvoiceId: { not: null }, provider: 'halyk' },
      orderBy: { createdAt: 'desc' },
    });
    if (!payout) {
      return { state: 'NOT_STARTED', amount: 0, cardMask: null, reason: null };
    }
    if (payout.status === PromoPayoutStatus.PAID) {
      return { state: 'PAID', amount: Number(payout.amount), cardMask: payout.cardMask, reason: null };
    }
    const state = await this.settle(payout.id);
    return {
      state: state.state === 'NOT_FOUND' || state.state === 'FOREIGN' ? 'NOT_STARTED' : state.state,
      amount: Number(payout.amount),
      cardMask: state.state === 'PAID' ? state.cardMask : null,
      reason: state.state === 'FAILED' || state.state === 'PENDING' ? state.reason : null,
    };
  }

  /** Halyk's postLink. Its body is not signed, so it only triggers a check. */
  async handleCallback(body: Record<string, unknown>) {
    const invoiceId = String(body?.invoiceID ?? body?.invoiceId ?? '').trim();
    if (!/^\d{6,15}$/.test(invoiceId)) {
      return { ok: true };
    }
    const payout = await this.prisma.ridePromoPayout.findUnique({
      where: { providerInvoiceId: invoiceId },
      select: { id: true },
    });
    if (payout) {
      await this.settle(payout.id).catch((error) => this.logger.warn(`callback check failed: ${String(error)}`));
    }
    return { ok: true };
  }

  /**
   * Before the office marks a request paid by hand or turns it down, make
   * sure Halyk is not paying it (or has not paid it) at the same time.
   */
  async assertOfficeMayClose(payoutId: string) {
    const payout = await this.prisma.ridePromoPayout.findUnique({ where: { id: payoutId } });
    if (!payout?.providerInvoiceId || payout.provider === 'forte' || !this.halyk.enabled) {
      return;
    }
    const state = await this.settle(payoutId);
    if (state.state === 'PAID') {
      throw new ConflictException('Эта заявка уже выплачена через Halyk');
    }
    if (state.state === 'PENDING') {
      throw new ConflictException('Водитель сейчас выводит деньги через Halyk. Подождите несколько минут.');
    }
    // Halyk knows nothing until the driver presses pay, but the page the
    // driver opened keeps working for a while. Closing the request under it
    // would let that page pay the same money a second time.
    const openFor = Date.now() - (payout.providerStartedAt?.getTime() ?? 0);
    if (openFor < INVOICE_REUSE_MS) {
      const minutes = Math.ceil((INVOICE_REUSE_MS - openFor) / 60_000);
      throw new ConflictException(
        `Водитель открыл страницу выплаты Halyk. Закрыть заявку можно через ${minutes} мин., если он не выведет деньги сам.`,
      );
    }
  }

  /** Asks Halyk about one payout and records the answer. */
  async settle(payoutId: string): Promise<HalykPayoutState> {
    const payout = await this.prisma.ridePromoPayout.findUnique({ where: { id: payoutId } });
    if (!payout?.providerInvoiceId || payout.provider === 'forte') {
      return { state: 'NOT_FOUND' };
    }
    if (payout.status === PromoPayoutStatus.PAID) {
      return { state: 'PAID', cardMask: payout.cardMask, reason: null };
    }
    const state = await this.halyk.payoutStatus(payout.providerInvoiceId, {
      amount: Number(payout.amount),
      notBefore: payout.providerStartedAt ?? payout.createdAt,
    });
    if (state.state === 'FOREIGN') {
      // Not ours: drop the number, the next attempt gets a new one.
      await this.prisma.ridePromoPayout.update({
        where: { id: payout.id },
        data: { providerInvoiceId: null, providerStartedAt: null, providerStatus: null, providerReason: null },
      });
      return { state: 'NOT_FOUND' };
    }
    if (state.state === 'PAID') {
      await this.prisma.ridePromoPayout.update({
        where: { id: payout.id },
        data: { providerStatus: 'PAID', cardMask: state.cardMask, providerReason: state.reason },
      });
      await this.ridePromo
        .markWithdrawalPaid(payout.id, `Halyk ePay ${state.cardMask ?? ''}`.trim())
        .catch((error) => {
          // Someone closed it a moment earlier; nothing more to do.
          if (!(error instanceof BadRequestException)) throw error;
        });
    } else if (state.state === 'FAILED' || state.state === 'PENDING') {
      await this.prisma.ridePromoPayout.update({
        where: { id: payout.id },
        data: { providerStatus: state.state, providerReason: state.reason },
      });
    }
    return state;
  }

  private async sweep() {
    const open = await this.prisma.ridePromoPayout.findMany({
      where: {
        status: PromoPayoutStatus.REQUESTED,
        providerInvoiceId: { not: null },
        provider: 'halyk',
        OR: [{ providerStatus: null }, { providerStatus: 'PENDING' }],
      },
      select: { id: true },
      take: 50,
    });
    for (const payout of open) {
      await this.settle(payout.id).catch(() => null);
    }
  }

  private async pendingPayoutFor(driverUserId: string) {
    const driver = await this.prisma.driverProfile.findUnique({ where: { userId: driverUserId }, select: { id: true } });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }
    const payout = await this.prisma.ridePromoPayout.findFirst({
      where: { driverId: driver.id, status: PromoPayoutStatus.REQUESTED },
    });
    if (!payout) {
      throw new BadRequestException('Нет заявки на вывод');
    }
    return payout;
  }

  private async nextInvoiceId() {
    if (this.halyk.mode === 'test') {
      // Halyk's test terminal is shared by everyone, so counting from one
      // would land on other people's old test payouts.
      return String(100_000_000_000 + Math.floor(Math.random() * 899_999_999_999));
    }
    const [row] = await this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT nextval('halyk_invoice_seq') AS n`;
    // Twelve digits on our own terminal; the last six count up, so they stay
    // unique as Halyk asks.
    return String(100_000_000_000n + BigInt(row.n));
  }
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function shell(body: string, head = '') {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Вывод денег</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,Roboto,sans-serif;background:#F4F4F5;color:#18181B;
display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box}
h1{font-size:22px;margin:0 0 8px}p{font-size:16px;color:#52525B;margin:0;line-height:1.45}
</style>${head}</head><body><main>${body}</main></body></html>`;
}

function resultPage(title: string, text: string) {
  return shell(`<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>`);
}

function payoutPage(scriptUrl: string, paymentObject: Record<string, unknown>, amount: number) {
  // JSON inside a script tag: "<" is escaped so no value can close the tag.
  const json = JSON.stringify(paymentObject).replace(/</g, '\\u003c');
  return shell(
    `<h1>Вывод ${amount.toLocaleString('ru-RU')} ₸</h1><p id="state">Открываем страницу Halyk…</p>`,
    `<script src="${escapeHtml(scriptUrl)}"></script>
<script>
window.addEventListener('load', function () {
  var payment = ${json};
  try {
    if (typeof halyk === 'undefined') throw new Error('no halyk');
    if (typeof halyk.oct === 'function') { halyk.oct(payment); } else { halyk.pay(payment); }
  } catch (e) {
    document.getElementById('state').textContent = 'Не удалось открыть страницу Halyk. Закройте и попробуйте ещё раз.';
  }
});
</script>`,
  );
}

export const halykReturnPage = (ok: boolean) =>
  ok
    ? resultPage('Готово', 'Проверяем выплату. Можно вернуться в приложение.')
    : resultPage('Выплата не прошла', 'Вернитесь в приложение и попробуйте ещё раз.');
