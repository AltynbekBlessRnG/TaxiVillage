import { Injectable, Logger } from '@nestjs/common';
import { NotificationsQueueService } from './notifications-queue.service';
import { LanguageService } from '../i18n/language.service';
import { translate } from '../i18n/translate';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly notificationsQueueService: NotificationsQueueService,
    private readonly languages: LanguageService,
  ) {}

  async sendPush(
    pushToken: string | null | undefined,
    payload: {
      title: string;
      body: string;
      data?: Record<string, unknown>;
      priority?: 'default' | 'normal' | 'high';
      ttl?: number;
    },
  ) {
    if (!pushToken) {
      return;
    }

    // Written in Russian at every call site; read in the recipient's language.
    const lang = await this.languages.forPushToken(pushToken);
    const localized =
      lang === 'ru'
        ? payload
        : { ...payload, title: translate(payload.title, lang), body: translate(payload.body, lang) };
    await this.notificationsQueueService.enqueuePush(pushToken, localized);
  }
}
