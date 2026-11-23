import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RidePromoController } from './ride-promo.controller';
import { RidePromoService } from './ride-promo.service';
import { HalykEpayClient } from '../payouts/halyk-epay.client';
import { HalykPayoutsService } from '../payouts/halyk-payouts.service';
import { HalykPayoutsController } from '../payouts/halyk-payouts.controller';

@Module({
  imports: [AuthModule, NotificationsModule],
  providers: [RidePromoService, HalykEpayClient, HalykPayoutsService],
  controllers: [RidePromoController, HalykPayoutsController],
  exports: [RidePromoService],
})
export class RidePromoModule {}
