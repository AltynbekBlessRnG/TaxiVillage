import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { RidesModule } from './rides/rides.module';
import { RidePromoModule } from './ride-promo/ride-promo.module';
import { DriversModule } from './drivers/drivers.module';
import { AdminModule } from './admin/admin.module';
import { UploadModule } from './upload/upload.module';
import { TariffsModule } from './tariffs/tariffs.module';
import { FavoriteAddressesModule } from './favorite-addresses/favorite-addresses.module';
import { ChatModule } from './chat/chat.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CourierOrdersModule } from './courier-orders/courier-orders.module';
import { CouriersModule } from './couriers/couriers.module';
import { MerchantsModule } from './merchants/merchants.module';
import { FoodOrdersModule } from './food-orders/food-orders.module';
import { IntercityTripsModule } from './intercity-trips/intercity-trips.module';
import { IntercityOrdersModule } from './intercity-orders/intercity-orders.module';
import { IntercityChatModule } from './intercity-chat/intercity-chat.module';
import { RedisModule } from './redis/redis.module';
import { HealthModule } from './health/health.module';
import { ModerationModule } from './moderation/moderation.module';
import { GeoModule } from './geo/geo.module';
import { PlacesModule } from './places/places.module';
import { CargoOrdersModule } from './cargo-orders/cargo-orders.module';
import { I18nModule } from './i18n/i18n.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.ENV_FILE || '.env',
    }),
    RedisModule,
    HealthModule,
    PrismaModule,
    I18nModule,
    AuthModule,
    UsersModule,
    RidesModule,
    RidePromoModule,
    DriversModule,
    AdminModule,
    UploadModule,
    TariffsModule,
    FavoriteAddressesModule,
    ChatModule,
    NotificationsModule,
    CourierOrdersModule,
    CouriersModule,
    MerchantsModule,
    FoodOrdersModule,
    IntercityTripsModule,
    IntercityOrdersModule,
    IntercityChatModule,
    ModerationModule,
    PlacesModule,
    CargoOrdersModule,
    GeoModule,
  ],
})
export class AppModule {}
