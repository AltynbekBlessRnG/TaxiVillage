import { Body, Controller, Get, Header, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import type { Request, Response } from 'express';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { FortePayoutsService } from './forte-payouts.service';

function baseUrlOf(req: Request) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return `${forwarded || req.protocol}://${req.get('host')}`;
}

@Controller()
export class FortePayoutsController {
  constructor(private readonly payouts: FortePayoutsService) {}

  /** Starts binding: returns ForteBank's page for the app's web view. */
  @Post('drivers/payout-card/bind')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  bind(@Req() req: any) {
    return this.payouts.startBinding(req.user.userId, baseUrlOf(req));
  }

  @Post('drivers/payout-card/bind/finish')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  finish(@Req() req: any) {
    return this.payouts.finishBinding(req.user.userId);
  }

  /** One tap: the open withdrawal goes to the bound card. */
  @Post('drivers/promo-payouts/card-withdraw')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  withdraw(@Req() req: any) {
    return this.payouts.withdraw(req.user.userId);
  }

  /** ForteBank's notification_url; public, and only a prompt to check. */
  @Post('payouts/forte/notify')
  @HttpCode(200)
  notify(@Body() body: Record<string, unknown>) {
    return this.payouts.handleNotification(body ?? {});
  }

  /** Where Forte's page sends the browser back; the app closes the web view here. */
  @Get('payouts/forte/return')
  @Header('Cache-Control', 'no-store')
  returned(@Res() res: Response) {
    res
      .type('html')
      .send(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<title>Готово</title><body style="font-family:system-ui;text-align:center;padding:40px">' +
          '<h2>Готово</h2><p>Вернитесь в приложение.</p></body>',
      );
  }
}
