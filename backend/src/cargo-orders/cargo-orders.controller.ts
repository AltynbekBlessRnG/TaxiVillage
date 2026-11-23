import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard } from '@nestjs/passport';
import { CargoVehicle, UserRole } from '@prisma/client/index';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CargoOrdersService } from './cargo-orders.service';

class CreateCargoOrderDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  pickupAddress!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  pickupLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  pickupLng?: number;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  dropoffAddress!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  dropoffLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  dropoffLng?: number;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  description!: string;

  @IsOptional()
  @IsEnum(CargoVehicle)
  vehicle?: CargoVehicle;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  loaders?: number;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(1_000_000)
  price!: number;
}

class CargoOfferDto {
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(1_000_000)
  price!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  comment?: string;
}

class CargoCapabilityDto {
  @IsBoolean()
  supportsCargo!: boolean;

  @IsOptional()
  @IsEnum(CargoVehicle)
  cargoVehicle?: CargoVehicle;
}

@Controller('cargo-orders')
@UseGuards(AuthGuard('jwt'))
export class CargoOrdersController {
  constructor(private readonly cargo: CargoOrdersService) {}

  // Driver routes first, so "driver" is never read as an order id.

  @Post('driver/capability')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  setCapability(@Body() dto: CargoCapabilityDto, @Req() req: any) {
    return this.cargo.setCapability(req.user.userId, dto.supportsCargo, dto.cargoVehicle);
  }

  @Get('driver/open')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  open(@Req() req: any) {
    return this.cargo.listOpenForDriver(req.user.userId);
  }

  @Get('driver/active')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  active(@Req() req: any) {
    return this.cargo.activeForDriver(req.user.userId);
  }

  @Post('driver/:id/offer')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  offer(@Param('id') id: string, @Body() dto: CargoOfferDto, @Req() req: any) {
    return this.cargo.makeOffer(req.user.userId, id, dto.price, dto.comment);
  }

  @Post('driver/:id/withdraw')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  withdraw(@Param('id') id: string, @Req() req: any) {
    return this.cargo.withdrawOffer(req.user.userId, id);
  }

  @Post('driver/:id/start')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  start(@Param('id') id: string, @Req() req: any) {
    return this.cargo.start(req.user.userId, id);
  }

  @Post('driver/:id/complete')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  complete(@Param('id') id: string, @Req() req: any) {
    return this.cargo.complete(req.user.userId, id);
  }

  @Post('driver/:id/cancel')
  @UseGuards(RolesGuard)
  @Roles(UserRole.DRIVER)
  driverCancel(@Param('id') id: string, @Req() req: any) {
    return this.cargo.cancelByDriver(req.user.userId, id);
  }

  @Post()
  create(@Body() dto: CreateCargoOrderDto, @Req() req: any) {
    return this.cargo.createOrder(req.user.userId, {
      ...dto,
      scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
    });
  }

  @Get('my')
  mine(@Req() req: any) {
    return this.cargo.listForPassenger(req.user.userId);
  }

  @Get(':id')
  byId(@Param('id') id: string, @Req() req: any) {
    return this.cargo.getOrderForPassenger(req.user.userId, id);
  }

  @Post(':id/offers/:offerId/accept')
  accept(@Param('id') id: string, @Param('offerId') offerId: string, @Req() req: any) {
    return this.cargo.acceptOffer(req.user.userId, id, offerId);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Req() req: any) {
    return this.cargo.cancelByPassenger(req.user.userId, id);
  }
}
