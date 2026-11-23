import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RidePromoController } from './ride-promo.controller';
import { RidePromoService } from './ride-promo.service';
import { LaunchMetricsService } from './launch-metrics.service';
import { HalykEpayClient } from '../payouts/halyk-epay.client';
import { HalykPayoutsService } from '../payouts/halyk-payouts.service';
import { HalykPayoutsController } from '../payouts/halyk-payouts.controller';
import { ForteClient } from '../payouts/forte.client';
import { FortePayoutsService } from '../payouts/forte-payouts.service';
import { FortePayoutsController } from '../payouts/forte-payouts.controller';

@Module({
  imports: [AuthModule, NotificationsModule],
  providers: [RidePromoService, LaunchMetricsService, HalykEpayClient, HalykPayoutsService, ForteClient, FortePayoutsService],
  controllers: [RidePromoController, HalykPayoutsController, FortePayoutsController],
  exports: [RidePromoService],
})
export class RidePromoModule {}
