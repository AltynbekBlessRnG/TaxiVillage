import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import {
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard } from '@nestjs/passport';
import { CourierOrderStatus, UserRole } from '@prisma/client/index';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CourierOrdersService } from './courier-orders.service';

class CreateCourierOrderDto {
  @IsString()
  pickupAddress!: string;

  @IsString()
  dropoffAddress!: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @IsLatitude()
  pickupLat?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @IsLongitude()
  pickupLng?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @IsLatitude()
  dropoffLat?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @IsLongitude()
  dropoffLng?: number;

  @IsString()
  itemDescription!: string;

  @IsOptional()
  @IsString()
  packageWeight?: string;

  @IsOptional()
  @IsString()
  packageSize?: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  @Max(1_000_000)
  estimatedPrice?: number;
}

class UpdateCourierOrderStatusDto {
  @IsEnum(CourierOrderStatus)
  status!: CourierOrderStatus;
}

@Controller('courier-orders')
export class CourierOrdersController {
  constructor(private readonly courierOrdersService: CourierOrdersService) {}

  @Get('current')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  getCurrent(@Req() req: any) {
    return this.courierOrdersService.getCurrentOrderForPassenger(req.user.userId);
  }

  @Get('my')
  @UseGuards(AuthGuard('jwt'))
  getMyOrders(@Req() req: any) {
    return this.courierOrdersService.getOrdersForUser(req.user.userId, req.user.role);
  }

  @Get('available')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.COURIER, UserRole.DRIVER)
  getAvailable(@Req() req: any) {
    return this.courierOrdersService.getAvailableOrdersForCourier(req.user.userId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  create(@Body() dto: CreateCourierOrderDto, @Req() req: any) {
    return this.courierOrdersService.createOrderForPassenger(req.user.userId, dto);
  }

  @Get(':id')
  @UseGuards(AuthGuard('jwt'))
  getById(@Param('id') id: string, @Req() req: any) {
    return this.courierOrdersService.getOrderByIdForUser(req.user.userId, req.user.role, id);
  }

  @Post(':id/cancel')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.PASSENGER)
  cancel(@Param('id') id: string, @Req() req: any) {
    return this.courierOrdersService.cancelOrderByPassenger(req.user.userId, id);
  }

  @Post(':id/accept')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.COURIER, UserRole.DRIVER)
  accept(@Param('id') id: string, @Req() req: any) {
    return this.courierOrdersService.acceptOrder(req.user.userId, id);
  }

  @Post(':id/reject')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.COURIER, UserRole.DRIVER)
  reject(@Param('id') id: string, @Req() req: any) {
    return this.courierOrdersService.rejectOrder(req.user.userId, id);
  }

  @Post(':id/status')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.COURIER, UserRole.DRIVER)
  updateStatus(@Param('id') id: string, @Body() dto: UpdateCourierOrderStatusDto, @Req() req: any) {
    return this.courierOrdersService.updateOrderStatus(req.user.userId, id, dto.status);
  }
}
