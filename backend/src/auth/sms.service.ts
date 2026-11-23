import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import type { Lang } from '../i18n/translate';

const MOBIZON_URL = 'https://api.mobizon.kz/service/Message/SendSmsMessage';
const HOUR_MS = 60 * 60 * 1000;

export type SmsResult = { sent: true } | { sent: false; reason: 'disabled' | 'not-kz' | 'limit' | 'failed' };

/**
 * Login codes by SMS through Mobizon (mobizon.kz). MOBIZON_API_KEY switches
 * it on; MOBIZON_FROM is the sender name once Mobizon has approved one.
 *
 * Every SMS costs money, and code pages are a favourite target for SMS
 * pumping, so: Kazakh mobile numbers only, a pause between sends, a few
 * per number per hour, and a daily ceiling for the whole service
 * (SMS_DAILY_LIMIT, 300 by default). Past a limit the app falls back to
 * Telegram instead of failing.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  get enabled() {
    return Boolean(this.apiKey);
  }

  private get apiKey() {
    return this.config.get<string>('MOBIZON_API_KEY')?.trim() || '';
  }

  /** Seconds before the same number may get another SMS. */
  get pauseSeconds() {
    return Number(this.config.get('SMS_RESEND_SECONDS') || 60);
  }

  /** 0 when the number may get an SMS now; otherwise how long to wait. */
  async secondsUntilNext(phone: string) {
    const recipient = kzMobile(phone);
    if (!this.enabled || !recipient) return 0;
    const last = await this.prisma.smsSend.findFirst({
      where: { phone: recipient, ok: true },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (!last) return 0;
    const left = this.pauseSeconds * 1000 - (Date.now() - last.createdAt.getTime());
    return left > 0 ? Math.ceil(left / 1000) : 0;
  }

  async sendCode(params: { phone: string; code: string; sessionId: string; lang: Lang }): Promise<SmsResult> {
    if (!this.enabled) return { sent: false, reason: 'disabled' };
    const recipient = kzMobile(params.phone);
    if (!recipient) return { sent: false, reason: 'not-kz' };

    const wait = await this.secondsUntilNext(params.phone);
    if (wait > 0) {
      throw new HttpException(`Подождите ${wait} сек. перед повторной отправкой кода.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    const now = Date.now();
    const [lastHour, today] = await Promise.all([
      this.prisma.smsSend.count({ where: { phone: recipient, createdAt: { gte: new Date(now - HOUR_MS) } } }),
      this.prisma.smsSend.count({ where: { ok: true, createdAt: { gte: new Date(now - 24 * HOUR_MS) } } }),
    ]);
    const perHour = Number(this.config.get('SMS_PER_PHONE_HOURLY') || 5);
    const perDay = Number(this.config.get('SMS_DAILY_LIMIT') || 300);
    if (lastHour >= perHour || today >= perDay) {
      this.logger.warn(`SMS limit reached (${lastHour}/h for a number, ${today}/day in all)`);
      return { sent: false, reason: 'limit' };
    }

    const text =
      params.lang === 'kk'
        ? `Zhetysu Go: кіру коды ${params.code}. Ешкімге айтпаңыз.`
        : `Zhetysu Go: код входа ${params.code}. Никому не сообщайте.`;
    const form = new URLSearchParams({ recipient, text });
    const from = this.config.get<string>('MOBIZON_FROM')?.trim();
    if (from) form.set('from', from);

    let error: string | null = null;
    try {
      const response = await fetch(`${MOBIZON_URL}?output=json&api=v1&apiKey=${encodeURIComponent(this.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(15_000),
      });
      const json = (await response.json().catch(() => null)) as { code?: number; message?: string } | null;
      if (!response.ok || json?.code !== 0) {
        error = `HTTP ${response.status}, code ${json?.code ?? '?'}: ${json?.message ?? ''}`.slice(0, 300);
      }
    } catch (e) {
      error = String(e).slice(0, 300);
    }
    await this.prisma.smsSend.create({
      data: { phone: recipient, sessionId: params.sessionId, ok: !error, error },
    });
    if (error) {
      this.logger.error(`Mobizon did not send: ${error}`);
      return { sent: false, reason: 'failed' };
    }
    return { sent: true };
  }
}

/** "+7 701 234-56-78" → "77012345678"; null for anything but a Kazakh mobile. */
export function kzMobile(phone: string) {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.length === 11 && digits.startsWith('8') ? `7${digits.slice(1)}` : digits;
  return /^77\d{9}$/.test(normalized) ? normalized : null;
}
