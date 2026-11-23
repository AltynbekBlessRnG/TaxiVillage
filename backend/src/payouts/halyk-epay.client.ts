import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Halyk ePay payouts to a card (OCT, "Вывод средств с платежной страницей").
 * The driver types the card on Halyk's own page, so no card number ever
 * reaches our server: https://epayment.kz/docs/withdrawal-request
 *
 * HALYK_EPAY_MODE=test uses Halyk's public test terminal (no contract
 * needed, test cards only). HALYK_EPAY_MODE=prod needs the client id, secret
 * and OCT terminal Halyk issues, plus the company card registered with them.
 * Anything else, or no mode, turns online payouts off.
 */

// Published on https://epayment.kz/docs/Test-credentials for everyone.
const PUBLIC_TEST = {
  clientId: 'test',
  clientSecret: 'yF587AV9Ms94qN2QShFzVR3vFnWkhjbAK3sG',
  octTerminal: 'c36b282f-6819-4d4f-85df-a4bdc8a8f703',
};

const HOSTS = {
  test: {
    oauth: 'https://test-epay-oauth.epayment.kz/oauth2/token',
    api: 'https://test-epay-api.epayment.kz',
    script: 'https://test-epay.epayment.kz/payform/payment-api.js',
  },
  prod: {
    oauth: 'https://epay-oauth.homebank.kz/oauth2/token',
    api: 'https://epay-api.homebank.kz',
    script: 'https://epay.homebank.kz/payform/payment-api.js',
  },
} as const;

const SCOPE = 'webapi usermanagement email_send verification statement statistics payment';

export type HalykPayoutState =
  | { state: 'PAID'; cardMask: string | null; reason: string | null }
  | { state: 'FAILED'; reason: string | null }
  | { state: 'PENDING'; reason: string | null }
  | { state: 'NOT_FOUND' }
  /** Halyk has a transaction under this number, but not this payout. */
  | { state: 'FOREIGN' };

/** The token object Halyk's page script takes as `auth`, as Halyk sent it. */
export type HalykAuth = Record<string, unknown> & { access_token: string };

// Reason codes Halyk documents as final refusals; anything else that is not
// a success is treated as "still in progress" and checked again later.
const FINAL_FAILURE_CODES = new Set(['05', '14', '51', '54', '57', '61', '62', '65', '487', '489', '488', '528', '529', '2678']);

@Injectable()
export class HalykEpayClient {
  private readonly logger = new Logger(HalykEpayClient.name);

  constructor(private readonly config: ConfigService) {}

  get mode(): 'test' | 'prod' | null {
    const mode = this.config.get<string>('HALYK_EPAY_MODE')?.trim().toLowerCase();
    if (mode === 'test') return 'test';
    if (mode === 'prod' && this.credentials()) return 'prod';
    return null;
  }

  get enabled() {
    return this.mode !== null;
  }

  get scriptUrl() {
    return HOSTS[this.requireMode()].script;
  }

  get terminal() {
    return this.requireCredentials().octTerminal;
  }

  /** A one-time token for one payout of `amount` tenge under `invoiceId`. */
  async payoutToken(params: {
    invoiceId: string;
    amount: number;
    postLink: string;
    failurePostLink: string;
  }): Promise<HalykAuth> {
    const creds = this.requireCredentials();
    const form = new FormData();
    form.set('grant_type', 'client_credentials');
    form.set('scope', SCOPE);
    form.set('client_id', creds.clientId);
    form.set('client_secret', creds.clientSecret);
    form.set('invoiceID', params.invoiceId);
    form.set('amount', String(params.amount));
    form.set('currency', 'KZT');
    form.set('terminal', creds.octTerminal);
    form.set('postLink', params.postLink);
    form.set('failurePostLink', params.failurePostLink);
    return this.requestToken(form);
  }

  /** What Halyk says happened to a payout; the only source we trust. */
  async payoutStatus(
    invoiceId: string,
    expected: { amount: number; notBefore: Date },
  ): Promise<HalykPayoutState> {
    const creds = this.requireCredentials();
    const form = new FormData();
    form.set('grant_type', 'client_credentials');
    form.set('scope', SCOPE);
    form.set('client_id', creds.clientId);
    form.set('client_secret', creds.clientSecret);
    form.set('terminal', creds.octTerminal);
    const auth = await this.requestToken(form);

    const url = `${HOSTS[this.requireMode()].api}/check-status/p2p/transaction/${encodeURIComponent(invoiceId)}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${auth.access_token}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => null)) as any;
    const resultCode = String(body?.resultCode ?? body?.result?.code ?? '');
    if (resultCode === '102') {
      return { state: 'NOT_FOUND' };
    }
    const p2p = body?.transaction?.p2p;
    const reasonCode = p2p?.reasonCode != null ? String(p2p.reasonCode) : null;
    const reason = (p2p?.reason as string | undefined) ?? body?.resultMessage ?? body?.result?.message ?? null;
    const statusName = String(p2p?.statusName ?? '').toUpperCase();

    // The number must be this payout's: same amount, made after we issued
    // it. Otherwise it is someone else's (Halyk's test terminal is shared)
    // or an old one, and must never count as paid.
    if (p2p && (resultCode === '100' || resultCode === '101')) {
      const amount = Number(p2p.amount);
      const created = Date.parse(String(p2p.createdDate ?? ''));
      const clockSlackMs = 10 * 60 * 1000;
      if (
        Math.round(amount) !== Math.round(expected.amount) ||
        !Number.isFinite(created) ||
        created < expected.notBefore.getTime() - clockSlackMs
      ) {
        this.logger.warn(`Halyk invoice ${invoiceId} belongs to another transaction`);
        return { state: 'FOREIGN' };
      }
    }

    if (resultCode === '100' && p2p) {
      if (statusName === 'CHARGE' || (reasonCode === '00' && !['REJECT', 'FAILED', 'CANCEL'].includes(statusName))) {
        return { state: 'PAID', cardMask: body?.transaction?.receiver?.panMask ?? null, reason };
      }
      if (['REJECT', 'FAILED', 'CANCEL', 'REFUND'].includes(statusName) || (reasonCode && FINAL_FAILURE_CODES.has(reasonCode))) {
        return { state: 'FAILED', reason };
      }
      return { state: 'PENDING', reason };
    }
    if (resultCode === '101') {
      return { state: 'FAILED', reason };
    }
    this.logger.warn(`Halyk status ${invoiceId}: HTTP ${response.status}, code ${resultCode || '?'}`);
    return { state: 'PENDING', reason };
  }

  private async requestToken(form: FormData): Promise<HalykAuth> {
    const response = await fetch(HOSTS[this.requireMode()].oauth, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => null)) as HalykAuth | null;
    if (!response.ok || !body?.access_token) {
      this.logger.error(`Halyk token failed: HTTP ${response.status}`);
      throw new ServiceUnavailableException('Halyk сейчас не отвечает, попробуйте через минуту');
    }
    return body;
  }

  private credentials() {
    const clientId = this.config.get<string>('HALYK_EPAY_CLIENT_ID')?.trim();
    const clientSecret = this.config.get<string>('HALYK_EPAY_CLIENT_SECRET')?.trim();
    const octTerminal = this.config.get<string>('HALYK_EPAY_OCT_TERMINAL')?.trim();
    return clientId && clientSecret && octTerminal ? { clientId, clientSecret, octTerminal } : null;
  }

  private requireMode() {
    const mode = this.mode;
    if (!mode) {
      throw new ServiceUnavailableException('Онлайн-выплаты не подключены');
    }
    return mode;
  }

  private requireCredentials() {
    return this.requireMode() === 'test' ? PUBLIC_TEST : this.credentials()!;
  }
}
