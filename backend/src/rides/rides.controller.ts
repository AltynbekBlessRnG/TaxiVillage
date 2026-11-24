import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { RidesService } from './rides.service';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AddressPrecision, RideStatus, UserRole } from '@prisma/client';
import { AuthGuard } from '@nestjs/passport';

/** Far above any taxi fare here, far below what the price column can hold. */
const MAX_RIDE_PRICE = 1_000_000;

/** A stop on the way. The estimate sends only coordinates; an order adds the address. */
class RideStopDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsNumber()
  @IsLatitude()
  @Type(() => Number)
  lat!: number;

  @IsNumber()
  @IsLongitude()
  @Type(() => Number)
  lng!: number;
}

class CreateRideDto {
  @IsString()
  fromAddress!: string;

  @IsString()
  toAddress!: string;

  @IsOptional()
  @IsNumber()
  @IsLatitude()
  @Type(() => Number)
  fromLat?: number;

  @IsOptional()
  @IsNumber()
  @IsLongitude()
  @Type(() => Number)
  fromLng?: number;

  @IsOptional()
  @IsNumber()
  @IsLatitude()
  @Type(() => Number)
  toLat?: number;

  @IsOptional()
  @IsNumber()
  @IsLongitude()
  @Type(() => Number)
  toLng?: number;

  @IsOptional()
  @IsEnum(AddressPrecision)
  pickupLocationPrecision?: AddressPrecision;

  @IsOptional()
  @IsEnum(AddressPrecision)
  dropoffLocationPrecision?: AddressPrecision;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_RIDE_PRICE)
  @Type(() => Number)
  estimatedPrice?: number;

  // ДОБАВЬ ЭТИ ДВА ПОЛЯ:
  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => RideStopDto)
  stops?: RideStopDto[];
}

class EstimateRideDto {
  @IsOptional()
  @IsNumber()
  @IsLatitude()
  @Type(() => Number)
  fromLat?: number;

  @IsOptional()
  @IsNumber()
  @IsLongitude()
  @Type(() => Number)
  fromLng?: number;

  @IsOptional()
  @IsNumber()
  @IsLatitude()
  @Type(() => Number)
  toLat?: number;

  @IsOptional()
  @IsNumber()
  @IsLongitude()
  @Type(() => Number)
  toLng?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => RideStopDto)
  stops?: RideStopDto[];
}

class RaiseRidePriceDto {
  @IsNumber()
  @Min(0)
  @Max(MAX_RIDE_PRICE)
  @Type(() => Number)
  estimatedPrice!: number;
}

class UpdateRideStatusDto {
  @IsEnum(RideStatus)
  status!: RideStatus;
}

class RateRideDto {
  @IsInt()
  @Min(1)
  @Max(5)
  @Type(() => Number)
  stars!: number;
}

class CompleteRideDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_RIDE_PRICE)
  @Type(() => Number)
  finalPrice?: number;
}

@Controller('rides')
export class RidesController {
  constructor(private readonly ridesService: RidesService) {}

  @Get('my')
  @UseGuards(AuthGuard('jwt'))
  getMyRides(@Req() req: any) {
    const userId: string = req.user.userId;
    const role: UserRole = req.user.role;
    return this.ridesService.getRidesForUser(userId, role);
  }

  @Get('current')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  getCurrentRide(@Req() req: any) {
    return this.ridesService.getCurrentRideForPassenger(req.user.userId);
  }

  @Get('offer/current')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  getPendingOffer(@Req() req: any) {
    return this.ridesService.getPendingOfferForDriver(req.user.userId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  create(@Body() dto: CreateRideDto, @Req() req: any) {
    const userId: string = req.user.userId;
    return this.ridesService.createRideForPassenger(userId, dto);
  }

  @Post('estimate')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  estimate(@Body() dto: EstimateRideDto, @Req() req: any) {
    return this.ridesService.estimateRidePrice(dto, req.user.userId);
  }

  @Post(':id/price')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  raisePrice(
    @Param('id') id: string,
    @Body() dto: RaiseRidePriceDto,
    @Req() req: any,
  ) {
    return this.ridesService.raiseRidePrice(
      req.user.userId,
      id,
      dto.estimatedPrice,
    );
  }

  @Get(':id')
  @UseGuards(AuthGuard('jwt'))
  getById(@Param('id') id: string, @Req() req: any) {
    return this.ridesService.getRideByIdForUser(
      req.user.userId,
      req.user.role,
      id,
    );
  }

  @Post(':id/cancel')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  cancel(@Param('id') id: string, @Req() req: any) {
    const userId: string = req.user.userId;
    return this.ridesService.cancelRideByPassenger(userId, id);
  }

  @Post(':id/status')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  updateStatus(@Param('id') id: string, @Body() dto: UpdateRideStatusDto, @Req() req: any) {
    const userId: string = req.user.userId;
    const role: UserRole = req.user.role;
    return this.ridesService.updateRideStatus(userId, role, id, dto.status);
  }

  @Post(':id/accept')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  accept(@Param('id') id: string, @Req() req: any) {
    const userId: string = req.user.userId;
    return this.ridesService.acceptRide(userId, id);
  }

  @Post(':id/reject')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  reject(@Param('id') id: string, @Req() req: any) {
    return this.ridesService.rejectRide(req.user.userId, id);
  }

  @Post(':id/complete')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.DRIVER)
  async complete(
    @Param('id') id: string,
    @Body() dto: CompleteRideDto,
    @Req() req: any,
  ) {
    const userId: string = req.user.userId;
    return this.ridesService.completeRide(userId, id, dto.finalPrice);
  }

  @Post(':id/rate')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  rate(@Param('id') id: string, @Body() dto: RateRideDto, @Req() req: any) {
    const userId: string = req.user.userId;
    return this.ridesService.rateRide(userId, id, dto.stars);
  }
}

