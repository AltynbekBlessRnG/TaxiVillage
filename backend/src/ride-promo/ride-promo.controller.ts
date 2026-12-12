import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { HalykPayoutsService } from '../payouts/halyk-payouts.service';
import { FortePayoutsService } from '../payouts/forte-payouts.service';
import { LaunchMetricsService } from './launch-metrics.service';
import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { AdminGuard } from '../auth/admin.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { RidePromoService } from './ride-promo.service';

class UpdateRidePromoSettingsDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cashbackCap?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  maxCashbacks?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalBudget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  weeklyBudget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minWithdrawal?: number;
}

class CashbackWithdrawalDto {
  @IsString()
  kaspiPhone!: string;
}

class UpdateDriverBonusSettingsDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  perRide?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  maxRidesPerDay?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  dailyTarget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  dailyTargetBonus?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalBudget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  weeklyBudget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minWithdrawal?: number;
}

class ReviewRideDto {
  @IsBoolean()
  approve!: boolean;
}

class WithdrawalDecisionDto {
  @IsOptional()
  @IsString()
  note?: string;
}

class CreatePayoutDto {
  @IsString()
  driverId!: string;

  /** The total the admin saw and transferred. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  amount?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

@Controller()
export class RidePromoController {
  constructor(
    private readonly ridePromoService: RidePromoService,
    private readonly halykPayouts: HalykPayoutsService,
    private readonly fortePayouts: FortePayoutsService,
    private readonly launchMetrics: LaunchMetricsService,
  ) {}

  // Not under rides/: RidesController's rides/:id would catch it.
  @Get('promo/cashback')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  getPassengerCashback(@Req() req: any) {
    return this.ridePromoService.getPassengerCashback(req.user.userId);
  }

  @Post('promo/cashback/withdraw')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  requestCashbackWithdrawal(@Req() req: any, @Body() dto: CashbackWithdrawalDto) {
    return this.ridePromoService.requestCashbackWithdrawal(req.user.userId, dto.kaspiPhone);
  }

  @Get('drivers/promo-payouts')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  async getDriverSummary(@Req() req: any) {
    const summary = await this.ridePromoService.getDriverSummary(req.user.userId);
    // How money leaves, in order of preference: to the card bound once
    // (ForteBank), through Halyk's page each time, or by the office by hand.
    const method = this.fortePayouts.enabled ? 'card' : this.halykPayouts.enabled ? 'page' : null;
    const card = method === 'card' ? await this.fortePayouts.cardFor(req.user.userId) : null;
    return { ...summary, withdrawal: { ...summary.withdrawal, online: Boolean(method), method, card } };
  }

  @Post('drivers/promo-payouts/withdraw')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  requestWithdrawal(@Req() req: any) {
    return this.ridePromoService.requestWithdrawal(req.user.userId);
  }

  @Get('admin/ride-promo')
  @UseGuards(AdminGuard)
  getAdminOverview() {
    return this.ridePromoService.getAdminOverview();
  }

  /** Rides, drivers and returning passengers per day, to judge the promo by. */
  @Get('admin/ride-promo/daily')
  @UseGuards(AdminGuard)
  getDailyMetrics(@Query('days') days?: string) {
    return this.launchMetrics.daily(Number(days) || 14);
  }

  @Patch('admin/ride-promo')
  @UseGuards(AdminGuard)
  updateSettings(@Body() dto: UpdateRidePromoSettingsDto) {
    return this.ridePromoService.updateSettings(dto);
  }

  @Patch('admin/driver-bonus')
  @UseGuards(AdminGuard)
  updateBonusSettings(@Body() dto: UpdateDriverBonusSettingsDto) {
    return this.ridePromoService.updateBonusSettings(dto);
  }

  @Post('admin/ride-promo/rides/:id/review')
  @UseGuards(AdminGuard)
  reviewRide(@Param('id') id: string, @Body() dto: ReviewRideDto) {
    return this.ridePromoService.reviewRide(id, dto.approve);
  }

  @Post('admin/ride-promo/payouts/:id/paid')
  @UseGuards(AdminGuard)
  async markWithdrawalPaid(@Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    await this.halykPayouts.assertOfficeMayClose(id);
    await this.fortePayouts.assertOfficeMayClose(id);
    return this.ridePromoService.markWithdrawalPaid(id, dto.note);
  }

  @Post('admin/ride-promo/payouts/:id/reject')
  @UseGuards(AdminGuard)
  async rejectWithdrawal(@Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    await this.halykPayouts.assertOfficeMayClose(id);
    await this.fortePayouts.assertOfficeMayClose(id);
    return this.ridePromoService.rejectWithdrawal(id, dto.note);
  }

  @Post('admin/ride-promo/cashback/:id/paid')
  @UseGuards(AdminGuard)
  markCashbackPaid(@Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    return this.ridePromoService.markCashbackPaid(id, dto.note);
  }

  @Post('admin/ride-promo/cashback/:id/reject')
  @UseGuards(AdminGuard)
  rejectCashback(@Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    return this.ridePromoService.rejectCashback(id, dto.note);
  }

  @Post('admin/ride-promo/payouts')
  @UseGuards(AdminGuard)
  createPayout(@Body() dto: CreatePayoutDto) {
    return this.ridePromoService.createPayout(dto.driverId, dto.amount, dto.note);
  }
}
