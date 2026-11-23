import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Lang } from './translate';

/**
 * Who reads which language. The app sends its language with every request;
 * it is stored only when it changes, so pushes sent later (when the phone
 * is asleep) go out in the right language.
 */
@Injectable()
export class LanguageService {
  private readonly logger = new Logger(LanguageService.name);
  private readonly known = new Map<string, Lang>();

  constructor(private readonly prisma: PrismaService) {}

  remember(userId: string, lang: Lang) {
    if (this.known.get(userId) === lang) return;
    if (this.known.size > 20_000) this.known.clear();
    this.known.set(userId, lang);
    this.prisma.user
      .updateMany({ where: { id: userId, NOT: { language: lang } }, data: { language: lang } })
      .catch((error) => {
        this.known.delete(userId);
        this.logger.warn(`language not saved: ${String(error)}`);
      });
  }

  async forPushToken(pushToken: string): Promise<Lang> {
    const user = await this.prisma.user
      .findFirst({ where: { pushToken }, select: { language: true } })
      .catch(() => null);
    return user?.language === 'kk' ? 'kk' : 'ru';
  }
}
