import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RidePromoController } from './ride-promo.controller';
import { RidePromoService } from './ride-promo.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  providers: [RidePromoService],
  controllers: [RidePromoController],
  exports: [RidePromoService],
})
export class RidePromoModule {}
