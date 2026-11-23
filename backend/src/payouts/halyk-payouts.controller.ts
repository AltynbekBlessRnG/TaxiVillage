import { Body, Controller, Get, Header, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import type { Request, Response } from 'express';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { HalykPayoutsService, halykReturnPage } from './halyk-payouts.service';

/** Where Halyk and the driver's browser can reach us, behind Render's proxy. */
function baseUrlOf(req: Request) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return `${forwarded || req.protocol}://${req.get('host')}`;
}

@Controller()
export class HalykPayoutsController {
  constructor(private readonly payouts: HalykPayoutsService) {}

  /** Opened by the app in a web view with the driver's token. */
  @Get('drivers/promo-payouts/halyk/page')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  @Header('Cache-Control', 'no-store')
  async page(@Req() req: any, @Res() res: Response) {
    const html = await this.payouts.payoutPage(req.user.userId, baseUrlOf(req));
    res.type('html').send(html);
  }

  @Post('drivers/promo-payouts/halyk/check')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  check(@Req() req: any) {
    return this.payouts.checkForDriver(req.user.userId);
  }

  /** Halyk's postLink; public, and only ever a hint to go and check. */
  @Post('payouts/halyk/callback')
  @HttpCode(200)
  callback(@Body() body: Record<string, unknown>) {
    return this.payouts.handleCallback(body ?? {});
  }

  /** Halyk sends the browser here when its page is done. */
  @Get('payouts/halyk/return')
  @Header('Cache-Control', 'no-store')
  returned(@Query('result') result: string, @Res() res: Response) {
    res.type('html').send(halykReturnPage(result !== 'fail'));
  }
}
