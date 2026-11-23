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
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RidePromoService } from '../ride-promo/ride-promo.service';
import { ForteClient, type FortePayoutState } from './forte.client';

const SWEEP_MS = 3 * 60 * 1000;

export type CardPayoutResult = {
  state: 'PAID' | 'FAILED' | 'PENDING' | 'NOT_STARTED';
  amount: number;
  cardMask: string | null;
  reason: string | null;
};

/**
 * Withdrawals to a card the driver bound once on ForteBank's page. The money
 * is the ИП's own (bonuses and free-ride compensation), sent by OCT.
 *
 * Safety rules, because this moves real money:
 * - one tracking id per payout while its fate is unknown; it is only replaced
 *   after Forte says it failed, so the same request can never pay twice;
 * - "paid" is only ever what Forte's status service says, for this amount;
 * - a timeout or an unclear answer leaves the payout pending and the sweep
 *   asks again; the office cannot close it by hand meanwhile.
 */
@Injectable()
export class FortePayoutsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FortePayoutsService.name);
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly forte: ForteClient,
    private readonly ridePromo: RidePromoService,
  ) {}

  onModuleInit() {
    if (!this.forte.enabled || process.env.NODE_ENV === 'test') return;
    this.sweepTimer = setInterval(() => {
      this.sweep().catch((error) => this.logger.warn(`forte sweep failed: ${String(error)}`));
    }, SWEEP_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  get enabled() {
    return this.forte.enabled;
  }

  async cardFor(driverUserId: string) {
    const driver = await this.driverFor(driverUserId);
    const card = await this.prisma.driverPayoutCard.findUnique({ where: { driverId: driver.id } });
    return card?.token ? { last4: card.last4, brand: card.brand } : null;
  }

  /** Opens Forte's page where the driver types the card once. */
  async startBinding(driverUserId: string, baseUrl: string) {
    const driver = await this.driverFor(driverUserId);
    const { checkoutToken, redirectUrl } = await this.forte.startCardBinding({
      trackingId: `bind-${driver.id}-${Date.now()}`,
      returnUrl: `${baseUrl}/api/payouts/forte/return`,
      notificationUrl: `${baseUrl}/api/payouts/forte/notify`,
    });
    await this.prisma.driverPayoutCard.upsert({
      where: { driverId: driver.id },
      create: { driverId: driver.id, provider: 'forte', pendingCheckout: checkoutToken, pendingStartedAt: new Date() },
      update: { pendingCheckout: checkoutToken, pendingStartedAt: new Date() },
    });
    return { url: redirectUrl };
  }

  /** After the page closes: asks Forte whether the card got bound. */
  async finishBinding(driverUserId: string) {
    const driver = await this.driverFor(driverUserId);
    const row = await this.prisma.driverPayoutCard.findUnique({ where: { driverId: driver.id } });
    if (!row?.pendingCheckout) {
      return { state: row?.token ? 'BOUND' : 'NOT_STARTED', card: row?.token ? { last4: row.last4, brand: row.brand } : null };
    }
    const result = await this.forte.bindingState(row.pendingCheckout);
    if (result.state === 'BOUND') {
      await this.prisma.driverPayoutCard.update({
        where: { driverId: driver.id },
        data: {
          token: result.card.token,
          last4: result.card.last4,
          brand: result.card.brand,
          pendingCheckout: null,
          pendingStartedAt: null,
        },
      });
      return { state: 'BOUND', card: { last4: result.card.last4, brand: result.card.brand } };
    }
    if (result.state === 'FAILED') {
      await this.prisma.driverPayoutCard.update({
        where: { driverId: driver.id },
        data: { pendingCheckout: null, pendingStartedAt: null },
      });
      return { state: 'FAILED', reason: result.reason, card: row.token ? { last4: row.last4, brand: row.brand } : null };
    }
    return { state: 'PENDING', card: row.token ? { last4: row.last4, brand: row.brand } : null };
  }

  /** Forte's callback carries nothing we trust; it only prompts a check. */
  async handleNotification(body: any) {
    const trackingId = String(body?.transaction?.tracking_id ?? body?.checkout?.order?.tracking_id ?? '');
    if (trackingId.startsWith('payout-')) {
      const payout = await this.prisma.ridePromoPayout.findUnique({
        where: { providerInvoiceId: trackingId },
        select: { id: true },
      });
      if (payout) await this.settle(payout.id).catch(() => null);
    }
    return { ok: true };
  }

  /**
   * Sends the driver's open withdrawal to their bound card. Safe to call
   * again: an attempt whose fate is unknown is asked about, not repeated.
   */
  async withdraw(driverUserId: string): Promise<CardPayoutResult> {
    const driver = await this.driverFor(driverUserId);
    const card = await this.prisma.driverPayoutCard.findUnique({ where: { driverId: driver.id } });
    if (!card?.token) {
      throw new BadRequestException('Сначала привяжите карту');
    }
    const payout = await this.prisma.ridePromoPayout.findFirst({
      where: { driverId: driver.id, status: PromoPayoutStatus.REQUESTED },
    });
    if (!payout) {
      throw new BadRequestException('Нет заявки на вывод');
    }
    const amount = Number(payout.amount);
    const mask = card.last4 ? `•••• ${card.last4}` : null;

    // An earlier attempt: find out what became of it before anything else.
    if (payout.providerInvoiceId && payout.provider === 'forte') {
      const known = await this.settle(payout.id);
      if (known.state === 'PAID') return { state: 'PAID', amount, cardMask: mask, reason: null };
      if (known.state === 'PENDING') {
        return { state: 'PENDING', amount, cardMask: mask, reason: known.reason };
      }
    } else if (payout.providerInvoiceId) {
      throw new ConflictException('Эта заявка уже выплачивается другим способом');
    }

    // Claim the payout for this attempt; a parallel tap loses here.
    const trackingId = `payout-${payout.id}-${randomUUID().slice(0, 8)}`;
    const claimed = await this.prisma.ridePromoPayout.updateMany({
      where: {
        id: payout.id,
        status: PromoPayoutStatus.REQUESTED,
        OR: [{ providerInvoiceId: null }, { providerStatus: 'FAILED', provider: 'forte' }],
      },
      data: {
        provider: 'forte',
        providerInvoiceId: trackingId,
        providerStartedAt: new Date(),
        providerStatus: 'PENDING',
        providerReason: null,
      },
    });
    if (claimed.count === 0) {
      return { state: 'PENDING', amount, cardMask: mask, reason: 'Выплата уже отправляется' };
    }

    const { firstName, lastName } = splitName(driver.fullName);
    let result: FortePayoutState;
    try {
      result = await this.forte.payout({ trackingId, amount, cardToken: card.token, firstName, lastName });
    } catch (error) {
      // No answer is not "no money sent": the sweep will ask Forte later.
      this.logger.warn(`forte payout ${trackingId} unanswered: ${String(error)}`);
      return { state: 'PENDING', amount, cardMask: mask, reason: null };
    }
    if (result.state === 'FAILED') {
      // Make sure: a refused duplicate may hide an earlier success.
      const check = await this.forte.payoutState(trackingId, amount).catch(() => null);
      if (check?.state === 'PAID') result = check;
    }
    await this.record(payout.id, result, mask);
    return {
      state: result.state === 'NOT_FOUND' ? 'PENDING' : result.state,
      amount,
      cardMask: mask,
      reason: result.state === 'FAILED' || result.state === 'PENDING' ? result.reason : null,
    };
  }

  /** Asks Forte about a payout and records the answer. */
  async settle(payoutId: string): Promise<FortePayoutState> {
    const payout = await this.prisma.ridePromoPayout.findUnique({ where: { id: payoutId } });
    if (!payout?.providerInvoiceId || payout.provider !== 'forte') return { state: 'NOT_FOUND' };
    if (payout.status === PromoPayoutStatus.PAID) return { state: 'PAID', uid: '', reason: null };
    const state = await this.forte.payoutState(payout.providerInvoiceId, Number(payout.amount));
    if (state.state === 'NOT_FOUND') {
      // Forte refused it outright, or never saw it: nothing was sent.
      if (payout.providerStatus === 'FAILED') {
        return { state: 'FAILED', reason: payout.providerReason };
      }
      const age = Date.now() - (payout.providerStartedAt?.getTime() ?? 0);
      if (age > 10 * 60 * 1000) {
        await this.record(payout.id, { state: 'FAILED', reason: 'Банк не получил запрос' }, payout.cardMask);
        return { state: 'FAILED', reason: 'Банк не получил запрос' };
      }
      return { state: 'PENDING', reason: null };
    }
    await this.record(payout.id, state, payout.cardMask);
    return state;
  }

  /** Before the office closes a request by hand, make sure Forte is not paying it. */
  async assertOfficeMayClose(payoutId: string) {
    const payout = await this.prisma.ridePromoPayout.findUnique({ where: { id: payoutId } });
    if (!payout?.providerInvoiceId || payout.provider !== 'forte' || !this.forte.enabled) return;
    const state = await this.settle(payoutId);
    if (state.state === 'PAID') throw new ConflictException('Эта заявка уже выплачена через ForteBank');
    if (state.state === 'PENDING') {
      throw new ConflictException('Выплата через ForteBank ещё проводится. Подождите несколько минут.');
    }
  }

  private async record(payoutId: string, state: FortePayoutState, mask: string | null) {
    if (state.state === 'PAID') {
      await this.prisma.ridePromoPayout.update({
        where: { id: payoutId },
        data: { providerStatus: 'PAID', providerReason: state.reason, cardMask: mask },
      });
      await this.ridePromo
        .markWithdrawalPaid(payoutId, `ForteBank ${mask ?? ''}`.trim())
        .catch((error) => {
          if (!(error instanceof BadRequestException)) throw error;
        });
    } else if (state.state === 'FAILED' || state.state === 'PENDING') {
      await this.prisma.ridePromoPayout.update({
        where: { id: payoutId },
        data: { providerStatus: state.state, providerReason: state.reason },
      });
    }
  }

  private async sweep() {
    const open = await this.prisma.ridePromoPayout.findMany({
      where: { status: PromoPayoutStatus.REQUESTED, provider: 'forte', providerStatus: 'PENDING' },
      select: { id: true },
      take: 50,
    });
    for (const payout of open) {
      await this.settle(payout.id).catch(() => null);
    }
  }

  private async driverFor(driverUserId: string) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { userId: driverUserId },
      select: { id: true, fullName: true },
    });
    if (!driver) throw new NotFoundException('Driver profile not found');
    return driver;
  }
}

/** Forte wants the recipient's first and last name; we have one field. */
export function splitName(fullName: string | null | undefined) {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Driver', lastName: 'Zhetysu' };
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts[1], lastName: parts[0] };
}
