import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CargoOrdersController } from './cargo-orders.controller';
import { CargoOrdersService } from './cargo-orders.service';

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [CargoOrdersController],
  providers: [CargoOrdersService],
})
export class CargoOrdersModule {}
