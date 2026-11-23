import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import { catchError, throwError } from 'rxjs';
import { LanguageService } from './language.service';
import { parseLang, translate, type Lang } from './translate';

/**
 * Reads the app's language from the X-Lang header: remembers it for pushes
 * and answers errors in it. Requests without the header (old app versions,
 * the admin panel) stay in Russian.
 */
@Injectable()
export class LanguageInterceptor implements NestInterceptor {
  constructor(private readonly languages: LanguageService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    const header = req?.headers?.['x-lang'];
    if (!header) return next.handle();
    const lang = parseLang(header);
    const userId = req.user?.userId;
    if (typeof userId === 'string') this.languages.remember(userId, lang);
    if (lang === 'ru') return next.handle();
    return next.handle().pipe(catchError((error) => throwError(() => translateError(error, lang))));
  }
}

function translateError(error: unknown, lang: Lang) {
  if (!(error instanceof HttpException)) return error;
  const body = error.getResponse();
  if (typeof body === 'string') {
    const text = translate(body, lang);
    return text === body ? error : new HttpException(text, error.getStatus());
  }
  if (body && typeof body === 'object' && 'message' in body) {
    const message = (body as { message: unknown }).message;
    const next = Array.isArray(message)
      ? message.map((m) => (typeof m === 'string' ? translate(m, lang) : m))
      : typeof message === 'string'
        ? translate(message, lang)
        : message;
    return new HttpException({ ...(body as object), message: next }, error.getStatus());
  }
  return error;
}
