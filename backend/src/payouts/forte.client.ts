import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * ForteBank e-commerce: payouts to a driver's card (OCT) by a card token.
 * https://docs.fortebank.com/ru/integration/card_api/transactions/payout/
 *
 * The driver binds the card once on Forte's own checkout page (a zero-amount
 * authorization with the "credit" contract), so the card number never reaches
 * us; we keep the token Forte returns and pay out to it.
 *
 * FORTE_SHOP_ID and FORTE_SECRET_KEY switch it on. FORTE_TEST=true sends
 * every request as a test transaction (Forte's test cards, no real money).
 */

const GATEWAY = 'https://gateway.fortebank.com';
const CHECKOUT = 'https://securepayments.fortebank.com/ctp/api/checkouts';

export type ForteCard = { token: string; last4: string | null; brand: string | null };

export type FortePayoutState =
  | { state: 'PAID'; uid: string; reason: string | null }
  | { state: 'FAILED'; reason: string | null }
  | { state: 'PENDING'; reason: string | null }
  | { state: 'NOT_FOUND' };

export type ForteBindingState =
  | { state: 'BOUND'; card: ForteCard }
  | { state: 'FAILED'; reason: string | null }
  | { state: 'PENDING' };

@Injectable()
export class ForteClient {
  private readonly logger = new Logger(ForteClient.name);

  constructor(private readonly config: ConfigService) {}

  get enabled() {
    return Boolean(this.shopId && this.secret);
  }

  private get shopId() {
    return this.config.get<string>('FORTE_SHOP_ID')?.trim() || '';
  }

  private get secret() {
    return this.config.get<string>('FORTE_SECRET_KEY')?.trim() || '';
  }

  get test() {
    return this.config.get<string>('FORTE_TEST')?.trim() === 'true';
  }

  /** Opens Forte's card page for a zero-amount binding; returns where to send the driver. */
  async startCardBinding(params: { trackingId: string; returnUrl: string; notificationUrl: string }) {
    const body = {
      checkout: {
        test: this.test,
        transaction_type: 'authorization',
        attempts: 3,
        settings: {
          return_url: params.returnUrl,
          notification_url: params.notificationUrl,
          language: 'ru',
        },
        payment_method: { types: ['credit_card'] },
        order: {
          amount: 0,
          currency: 'KZT',
          description: 'Привязка карты для выплат Zhetysu Go',
          tracking_id: params.trackingId,
          additional_data: { contract: ['credit', 'card_on_file'] },
        },
      },
    };
    const res = await this.call('POST', CHECKOUT, body, '2');
    const token = res?.checkout?.token;
    const redirectUrl = res?.checkout?.redirect_url;
    if (!token || !redirectUrl) {
      this.logger.error(`Forte checkout without token: ${JSON.stringify(res).slice(0, 300)}`);
      throw new ServiceUnavailableException('ForteBank не открыл страницу карты, попробуйте ещё раз');
    }
    return { checkoutToken: String(token), redirectUrl: String(redirectUrl) };
  }

  /**
   * How a binding went: asked from Forte (checkout, then its gateway
   * transaction), never taken from what the app or a callback says.
   */
  async bindingState(checkoutToken: string): Promise<ForteBindingState> {
    const res = await this.call('GET', `${CHECKOUT}/${encodeURIComponent(checkoutToken)}`, undefined, '2');
    const checkout = res?.checkout ?? {};
    const gateway = checkout.gateway_response ?? {};
    const tx = gateway.authorization ?? gateway.payment ?? gateway.transaction ?? {};
    const status = String(tx.status ?? checkout.status ?? '').toLowerCase();
    const uid = tx.uid ?? gateway.uid;
    if (status === 'successful' && uid) {
      const full = await this.call('GET', `${GATEWAY}/transactions/${encodeURIComponent(uid)}`);
      const card = full?.transaction?.credit_card ?? {};
      if (!card.token) {
        this.logger.error(`Forte binding ${uid} returned no card token`);
        return { state: 'FAILED', reason: 'Банк не вернул токен карты' };
      }
      return {
        state: 'BOUND',
        card: { token: String(card.token), last4: card.last_4 ?? null, brand: card.brand ?? null },
      };
    }
    if (status === 'failed' || status === 'error' || checkout.expired === true) {
      return { state: 'FAILED', reason: tx.message ?? checkout.message ?? null };
    }
    return { state: 'PENDING' };
  }

  /** Sends tenge to a bound card. Amount goes in tiyn (minor units). */
  async payout(params: {
    trackingId: string;
    amount: number;
    cardToken: string;
    firstName: string;
    lastName: string;
  }): Promise<FortePayoutState> {
    const body = {
      request: {
        amount: Math.round(params.amount * 100),
        currency: 'KZT',
        description: 'Выплата водителю Zhetysu Go',
        tracking_id: params.trackingId,
        test: this.test,
        recipient_credit_card: { token: params.cardToken },
        recipient_billing_address: { first_name: params.firstName, last_name: params.lastName },
      },
    };
    const res = await this.call('POST', `${GATEWAY}/transactions/payouts`, body);
    const tx = res?.transaction ?? res;
    // A refused request (bad params, E.1027 and the like) comes back with an
    // error message and no transaction status: nothing was sent.
    if (!tx?.status && (res?.message || res?.errors)) {
      return { state: 'FAILED', reason: String(res.message ?? 'ForteBank отклонил запрос') };
    }
    return this.readPayout(tx, params.amount);
  }

  /** What Forte has under our tracking id; the only source we trust. */
  async payoutState(trackingId: string, amount: number): Promise<FortePayoutState> {
    const res = await this.call(
      'GET',
      `${GATEWAY}/v2/transactions/tracking_id/${encodeURIComponent(trackingId)}`,
      undefined,
      undefined,
      true,
    );
    if (!res) return { state: 'NOT_FOUND' };
    const list: any[] = Array.isArray(res.transactions)
      ? res.transactions
      : res.transaction
        ? [res.transaction]
        : [];
    // Only a payout of this amount under this id is ours.
    const mine = list.filter(
      (tx) => String(tx?.type ?? '').includes('payout') && Number(tx?.amount) === Math.round(amount * 100),
    );
    if (mine.length === 0) return { state: 'NOT_FOUND' };
    const paid = mine.find((tx) => tx.status === 'successful');
    if (paid) return { state: 'PAID', uid: String(paid.uid), reason: paid.message ?? null };
    if (mine.some((tx) => tx.status === 'incomplete' || !tx.status)) {
      return { state: 'PENDING', reason: null };
    }
    return { state: 'FAILED', reason: mine[mine.length - 1]?.message ?? null };
  }

  private readPayout(tx: any, amount: number): FortePayoutState {
    const status = String(tx?.status ?? '').toLowerCase();
    if (status === 'successful' && Number(tx?.amount ?? Math.round(amount * 100)) === Math.round(amount * 100)) {
      return { state: 'PAID', uid: String(tx.uid), reason: tx.message ?? null };
    }
    if (status === 'failed') {
      return { state: 'FAILED', reason: tx.friendly_message ?? tx.message ?? null };
    }
    return { state: 'PENDING', reason: tx?.message ?? null };
  }

  private async call(method: 'GET' | 'POST', url: string, body?: unknown, apiVersion = '3', allowNotFound = false) {
    if (!this.enabled) {
      throw new ServiceUnavailableException('Выплаты через ForteBank не подключены');
    }
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.shopId}:${this.secret}`).toString('base64')}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-API-Version': apiVersion,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    if (allowNotFound && response.status === 404) return null;
    const json = (await response.json().catch(() => null)) as any;
    if (!response.ok && !json?.transaction && !json?.checkout) {
      this.logger.error(`Forte ${method} ${url.replace(/\/[^/]+$/, '/…')}: HTTP ${response.status}`);
      if (response.status >= 500 || response.status === 0) {
        throw new ServiceUnavailableException('ForteBank сейчас не отвечает, попробуйте через минуту');
      }
    }
    return json;
  }
}
