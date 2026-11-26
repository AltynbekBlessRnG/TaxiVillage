import { BadRequestException, CallHandler, Injectable, NestInterceptor } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { catchError, throwError } from 'rxjs';

/**
 * A number too big for its column (a price of 10^15, a quantity of a
 * billion) used to surface as a 500. It is the sender's mistake, so it is
 * answered as one. Fields should carry their own @Max; this is the net
 * under the ones that do not.
 */
@Injectable()
export class BadNumberInterceptor implements NestInterceptor {
  intercept(_context: unknown, next: CallHandler) {
    return next.handle().pipe(
      catchError((error) =>
        throwError(() =>
          error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2020' || error.code === 'P2000')
            ? new BadRequestException('Слишком большое значение')
            : error,
        ),
      ),
    );
  }
}
