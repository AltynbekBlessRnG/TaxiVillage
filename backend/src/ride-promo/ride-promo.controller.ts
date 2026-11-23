import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { HalykPayoutsService } from '../payouts/halyk-payouts.service';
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
import { PrismaService } from '../prisma/prisma.service';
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
  freeRideCap?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  maxFreeRides?: number;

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
    private readonly prisma: PrismaService,
    private readonly halykPayouts: HalykPayoutsService,
  ) {}

  // Not under rides/: RidesController's rides/:id would catch it.
  @Get('promo/free-rides')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  async getPassengerStatus(@Req() req: any) {
    const passenger = await this.prisma.passengerProfile.findUnique({
      where: { userId: req.user.userId },
      select: { id: true },
    });
    if (!passenger) {
      throw new NotFoundException('Passenger profile not found');
    }
    return this.ridePromoService.getPassengerStatus(passenger.id);
  }

  @Get('drivers/promo-payouts')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  async getDriverSummary(@Req() req: any) {
    const summary = await this.ridePromoService.getDriverSummary(req.user.userId);
    // The app offers "to my card now" only when Halyk payouts are switched on.
    return { ...summary, withdrawal: { ...summary.withdrawal, online: this.halykPayouts.enabled } };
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
    return this.ridePromoService.markWithdrawalPaid(id, dto.note);
  }

  @Post('admin/ride-promo/payouts/:id/reject')
  @UseGuards(AdminGuard)
  async rejectWithdrawal(@Param('id') id: string, @Body() dto: WithdrawalDecisionDto) {
    await this.halykPayouts.assertOfficeMayClose(id);
    return this.ridePromoService.rejectWithdrawal(id, dto.note);
  }

  @Post('admin/ride-promo/payouts')
  @UseGuards(AdminGuard)
  createPayout(@Body() dto: CreatePayoutDto) {
    return this.ridePromoService.createPayout(dto.driverId, dto.amount, dto.note);
  }
}
