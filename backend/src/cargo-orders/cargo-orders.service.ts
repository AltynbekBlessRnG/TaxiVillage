import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  CargoOfferStatus,
  CargoOrderStatus,
  CargoVehicle,
  DriverStatus,
  Prisma,
} from '@prisma/client/index';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { withSerializableRetry } from '../ride-promo/ride-promo.service';

/** An open job nobody took is stale after this long and leaves the board. */
const OPEN_ORDER_TTL_MS = 6 * 60 * 60 * 1000;
const ACTIVE_STATUSES: CargoOrderStatus[] = [
  CargoOrderStatus.OPEN,
  CargoOrderStatus.ASSIGNED,
  CargoOrderStatus.IN_PROGRESS,
];
const DRIVER_BUSY_STATUSES: CargoOrderStatus[] = [CargoOrderStatus.ASSIGNED, CargoOrderStatus.IN_PROGRESS];

export const CARGO_VEHICLE_LABELS: Record<CargoVehicle, string> = {
  ANY: 'Любая машина',
  PICKUP: 'Легковая или пикап',
  GAZELLE: 'Газель',
  TRUCK: 'Грузовик',
};

export type CreateCargoOrderInput = {
  pickupAddress: string;
  pickupLat?: number;
  pickupLng?: number;
  dropoffAddress: string;
  dropoffLat?: number;
  dropoffLng?: number;
  description: string;
  vehicle?: CargoVehicle;
  loaders?: number;
  scheduledAt?: Date | null;
  price: number;
};

const driverCard = {
  select: {
    id: true,
    fullName: true,
    rating: true,
    documentsVerified: true,
    cargoVehicle: true,
    car: { select: { make: true, model: true, color: true, plateNumber: true } },
  },
} as const;

const money = (value: Prisma.Decimal | number | string | null | undefined) =>
  Math.round(Number(value ?? 0)).toLocaleString('ru-RU').replace(/ /g, ' ');

@Injectable()
export class CargoOrdersService {
  private readonly logger = new Logger(CargoOrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- client

  private async passengerFor(userId: string) {
    const existing = await this.prisma.passengerProfile.findUnique({ where: { userId } });
    if (existing) {
      return existing;
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) {
      throw new NotFoundException('Пользователь не найден');
    }
    return this.prisma.passengerProfile.create({ data: { userId } });
  }

  async createOrder(userId: string, input: CreateCargoOrderInput) {
    const passenger = await this.passengerFor(userId);
    const description = input.description.trim();
    const pickupAddress = input.pickupAddress.trim();
    const dropoffAddress = input.dropoffAddress.trim();
    if (!description || !pickupAddress || !dropoffAddress) {
      throw new BadRequestException('Напишите, что везти, откуда и куда');
    }
    if (input.scheduledAt && input.scheduledAt.getTime() < Date.now() - 5 * 60_000) {
      throw new BadRequestException('Время перевозки уже прошло');
    }

    const active = await this.prisma.cargoOrder.findFirst({
      where: { passengerId: passenger.id, status: { in: ACTIVE_STATUSES }, ...this.notStale() },
      select: { id: true },
    });
    if (active) {
      throw new ConflictException({
        message: 'У вас уже есть грузовой заказ. Завершите или отмените его.',
        orderId: active.id,
      });
    }

    const order = await this.prisma.cargoOrder.create({
      data: {
        passengerId: passenger.id,
        pickupAddress,
        pickupLat: input.pickupLat,
        pickupLng: input.pickupLng,
        dropoffAddress,
        dropoffLat: input.dropoffLat,
        dropoffLng: input.dropoffLng,
        description,
        vehicle: input.vehicle ?? CargoVehicle.ANY,
        loaders: Math.max(0, Math.min(input.loaders ?? 0, 6)),
        scheduledAt: input.scheduledAt ?? null,
        price: new Prisma.Decimal(Math.round(input.price)),
      },
    });

    await this.notifyCargoDrivers(order).catch((error) =>
      this.logger.warn(`cargo push failed: ${String(error)}`),
    );
    return this.getOrderForPassenger(userId, order.id);
  }

  async getOrderForPassenger(userId: string, orderId: string) {
    const passenger = await this.passengerFor(userId);
    const order = await this.prisma.cargoOrder.findUnique({
      where: { id: orderId },
      include: {
        driver: { select: { ...driverCard.select, user: { select: { phone: true } } } },
        offers: {
          where: { status: { in: [CargoOfferStatus.PENDING, CargoOfferStatus.ACCEPTED] } },
          include: { driver: driverCard },
          orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (!order || order.passengerId !== passenger.id) {
      throw new NotFoundException('Заказ не найден');
    }
    return this.withExpiry(order);
  }

  /** The client's current job, if any, and the last ones. */
  async listForPassenger(userId: string) {
    const passenger = await this.passengerFor(userId);
    const orders = await this.prisma.cargoOrder.findMany({
      where: { passengerId: passenger.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { _count: { select: { offers: { where: { status: CargoOfferStatus.PENDING } } } } },
    });
    const shaped = orders.map((order) => this.withExpiry(order));
    return {
      active: shaped.find((order) => ACTIVE_STATUSES.includes(order.status)) ?? null,
      history: shaped.filter((order) => !ACTIVE_STATUSES.includes(order.status)),
    };
  }

  async acceptOffer(userId: string, orderId: string, offerId: string) {
    const passenger = await this.passengerFor(userId);
    const result = await withSerializableRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          const order = await tx.cargoOrder.findUnique({ where: { id: orderId } });
          if (!order || order.passengerId !== passenger.id) {
            throw new NotFoundException('Заказ не найден');
          }
          if (order.status !== CargoOrderStatus.OPEN || this.isStale(order)) {
            throw new ConflictException('Этот заказ уже не ждёт предложений');
          }
          const offer = await tx.cargoOffer.findUnique({ where: { id: offerId } });
          if (!offer || offer.orderId !== order.id || offer.status !== CargoOfferStatus.PENDING) {
            throw new ConflictException('Водитель отозвал предложение');
          }
          const busy = await tx.cargoOrder.findFirst({
            where: { driverId: offer.driverId, status: { in: DRIVER_BUSY_STATUSES } },
            select: { id: true },
          });
          if (busy) {
            await tx.cargoOffer.update({ where: { id: offer.id }, data: { status: CargoOfferStatus.WITHDRAWN } });
            throw new ConflictException('Этот водитель уже взял другой заказ. Выберите другого.');
          }

          await tx.cargoOrder.update({
            where: { id: order.id },
            data: {
              status: CargoOrderStatus.ASSIGNED,
              driverId: offer.driverId,
              finalPrice: offer.price,
              assignedAt: new Date(),
            },
          });
          await tx.cargoOffer.update({ where: { id: offer.id }, data: { status: CargoOfferStatus.ACCEPTED } });
          const losers = await tx.cargoOffer.findMany({
            where: { orderId: order.id, status: CargoOfferStatus.PENDING, id: { not: offer.id } },
            select: { driverId: true },
          });
          await tx.cargoOffer.updateMany({
            where: { orderId: order.id, status: CargoOfferStatus.PENDING, id: { not: offer.id } },
            data: { status: CargoOfferStatus.DECLINED },
          });
          return { winnerId: offer.driverId, loserIds: losers.map((loser) => loser.driverId), price: offer.price };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );

    const order = await this.getOrderForPassenger(userId, orderId);
    await this.pushDrivers([result.winnerId], {
      title: 'Клиент выбрал вас',
      body: `Грузовой заказ за ${money(result.price)} ₸: ${order.pickupAddress} → ${order.dropoffAddress}`,
      data: { type: 'CARGO_ASSIGNED', orderId },
    });
    await this.pushDrivers(result.loserIds, {
      title: 'Клиент выбрал другого водителя',
      body: `${order.pickupAddress} → ${order.dropoffAddress}`,
      data: { type: 'CARGO_DECLINED', orderId },
    });
    return order;
  }

  async cancelByPassenger(userId: string, orderId: string) {
    const passenger = await this.passengerFor(userId);
    const order = await this.prisma.cargoOrder.findUnique({ where: { id: orderId } });
    if (!order || order.passengerId !== passenger.id) {
      throw new NotFoundException('Заказ не найден');
    }
    if (order.status !== CargoOrderStatus.OPEN && order.status !== CargoOrderStatus.ASSIGNED) {
      throw new ConflictException('Этот заказ уже нельзя отменить');
    }
    const updated = await this.prisma.cargoOrder.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: CargoOrderStatus.CANCELED, canceledAt: new Date() },
    });
    if (updated.count === 0) {
      throw new ConflictException('Заказ уже изменился, обновите экран');
    }
    const offers = await this.prisma.cargoOffer.findMany({
      where: { orderId: order.id, status: { in: [CargoOfferStatus.PENDING, CargoOfferStatus.ACCEPTED] } },
      select: { driverId: true },
    });
    await this.prisma.cargoOffer.updateMany({
      where: { orderId: order.id, status: CargoOfferStatus.PENDING },
      data: { status: CargoOfferStatus.DECLINED },
    });
    await this.pushDrivers(
      offers.map((offer) => offer.driverId),
      {
        title: 'Клиент отменил грузовой заказ',
        body: `${order.pickupAddress} → ${order.dropoffAddress}`,
        data: { type: 'CARGO_CANCELED', orderId },
      },
    );
    return this.getOrderForPassenger(userId, orderId);
  }

  // ---------------------------------------------------------------- driver

  private async cargoDriverFor(userId: string) {
    const driver = await this.prisma.driverProfile.findUnique({ where: { userId } });
    if (!driver) {
      throw new NotFoundException('Профиль водителя не найден');
    }
    if (!driver.supportsCargo) {
      throw new ForbiddenException('Включите грузовые заказы в профиле');
    }
    if (driver.status !== DriverStatus.APPROVED) {
      throw new ForbiddenException('Профиль водителя ещё не проверен');
    }
    return driver;
  }

  /** Open jobs on the board, each with this driver's own offer if any. */
  async listOpenForDriver(userId: string) {
    const driver = await this.cargoDriverFor(userId);
    const orders = await this.prisma.cargoOrder.findMany({
      where: { status: CargoOrderStatus.OPEN, ...this.notStale() },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        offers: { where: { driverId: driver.id } },
        _count: { select: { offers: { where: { status: CargoOfferStatus.PENDING } } } },
      },
    });
    return orders.map(({ offers, _count, ...order }) => {
      const mine = offers[0] && offers[0].status !== CargoOfferStatus.WITHDRAWN ? offers[0] : null;
      const minePending = mine?.status === CargoOfferStatus.PENDING ? 1 : 0;
      return {
      ...this.withExpiry(order),
      // Other drivers' offers only: the driver's own is shown as myOffer.
      otherOffers: _count.offers - minePending,
      myOffer: mine,
      distanceKm:
        driver.lat != null && driver.lng != null && order.pickupLat != null && order.pickupLng != null
          ? Math.round(distanceKm(driver.lat, driver.lng, order.pickupLat, order.pickupLng) * 10) / 10
          : null,
      };
    });
  }

  /** The job this driver is doing now, with the client's phone. */
  async activeForDriver(userId: string) {
    const driver = await this.cargoDriverFor(userId);
    return this.prisma.cargoOrder.findFirst({
      where: { driverId: driver.id, status: { in: DRIVER_BUSY_STATUSES } },
      include: { passenger: { select: { fullName: true, user: { select: { phone: true } } } } },
      orderBy: { assignedAt: 'desc' },
    });
  }

  async makeOffer(userId: string, orderId: string, price: number, comment?: string) {
    const driver = await this.cargoDriverFor(userId);
    const busy = await this.prisma.cargoOrder.findFirst({
      where: { driverId: driver.id, status: { in: DRIVER_BUSY_STATUSES } },
      select: { id: true },
    });
    if (busy) {
      throw new ConflictException('Сначала завершите текущий грузовой заказ');
    }
    const order = await this.prisma.cargoOrder.findUnique({
      where: { id: orderId },
      include: { passenger: { select: { user: { select: { pushToken: true } } } } },
    });
    if (!order || order.status !== CargoOrderStatus.OPEN || this.isStale(order)) {
      throw new ConflictException('Клиент уже выбрал водителя или отменил заказ');
    }

    const offer = await this.prisma.cargoOffer.upsert({
      where: { orderId_driverId: { orderId, driverId: driver.id } },
      create: {
        orderId,
        driverId: driver.id,
        price: new Prisma.Decimal(Math.round(price)),
        comment: comment?.trim() || null,
      },
      update: {
        price: new Prisma.Decimal(Math.round(price)),
        comment: comment?.trim() || null,
        status: CargoOfferStatus.PENDING,
      },
    });
    // A late offer on a job that closed between the check and the write.
    const still = await this.prisma.cargoOrder.findUnique({ where: { id: orderId }, select: { status: true } });
    if (still?.status !== CargoOrderStatus.OPEN) {
      await this.prisma.cargoOffer.update({ where: { id: offer.id }, data: { status: CargoOfferStatus.DECLINED } });
      throw new ConflictException('Клиент уже выбрал водителя или отменил заказ');
    }

    await this.notificationsService
      .sendPush(order.passenger.user.pushToken, {
        title: `Водитель предлагает ${money(price)} ₸`,
        body: `${driver.fullName || 'Водитель'} готов перевезти: ${order.description}`.slice(0, 160),
        data: { type: 'CARGO_OFFER', orderId },
        priority: 'high',
      })
      .catch(() => null);
    return offer;
  }

  async withdrawOffer(userId: string, orderId: string) {
    const driver = await this.cargoDriverFor(userId);
    await this.prisma.cargoOffer.updateMany({
      where: { orderId, driverId: driver.id, status: CargoOfferStatus.PENDING },
      data: { status: CargoOfferStatus.WITHDRAWN },
    });
    return { ok: true };
  }

  async start(userId: string, orderId: string) {
    return this.moveDriverOrder(userId, orderId, CargoOrderStatus.ASSIGNED, CargoOrderStatus.IN_PROGRESS, {
      title: 'Водитель начал перевозку',
      body: 'Груз в пути',
    });
  }

  async complete(userId: string, orderId: string) {
    return this.moveDriverOrder(userId, orderId, CargoOrderStatus.IN_PROGRESS, CargoOrderStatus.COMPLETED, {
      title: 'Перевозка завершена',
      body: 'Спасибо, что выбрали Zhetysu Go',
    });
  }

  /**
   * The chosen driver backs out before starting: the job goes back on the
   * board with the other offers still standing, so the client can pick again.
   */
  async cancelByDriver(userId: string, orderId: string) {
    const driver = await this.cargoDriverFor(userId);
    const order = await this.prisma.cargoOrder.findUnique({
      where: { id: orderId },
      include: { passenger: { select: { user: { select: { pushToken: true } } } } },
    });
    if (!order || order.driverId !== driver.id) {
      throw new NotFoundException('Заказ не найден');
    }
    if (order.status !== CargoOrderStatus.ASSIGNED) {
      throw new ConflictException('Начатую перевозку отменить нельзя, завершите её');
    }
    // Reopen only if it is still this driver's and still waiting: a client
    // who cancelled at the same moment must not find the order back on the board.
    await this.prisma.$transaction(async (tx) => {
      const reopened = await tx.cargoOrder.updateMany({
        where: { id: order.id, driverId: driver.id, status: CargoOrderStatus.ASSIGNED },
        data: { status: CargoOrderStatus.OPEN, driverId: null, finalPrice: null, assignedAt: null },
      });
      if (reopened.count === 0) {
        throw new ConflictException('Заказ уже изменился, обновите экран');
      }
      await tx.cargoOffer.updateMany({
        where: { orderId: order.id, driverId: driver.id },
        data: { status: CargoOfferStatus.WITHDRAWN },
      });
      await tx.cargoOffer.updateMany({
        where: { orderId: order.id, status: CargoOfferStatus.DECLINED },
        data: { status: CargoOfferStatus.PENDING },
      });
    });
    await this.notificationsService
      .sendPush(order.passenger.user.pushToken, {
        title: 'Водитель отказался от заказа',
        body: 'Выберите другое предложение или подождите новые',
        data: { type: 'CARGO_REOPENED', orderId },
        priority: 'high',
      })
      .catch(() => null);
    return { ok: true };
  }

  async setCapability(userId: string, supportsCargo: boolean, cargoVehicle?: CargoVehicle | null) {
    const driver = await this.prisma.driverProfile.findUnique({ where: { userId } });
    if (!driver) {
      throw new NotFoundException('Профиль водителя не найден');
    }
    if (supportsCargo && (!cargoVehicle || cargoVehicle === CargoVehicle.ANY)) {
      throw new BadRequestException('Выберите, какая у вас машина');
    }
    return this.prisma.driverProfile.update({
      where: { userId },
      data: { supportsCargo, cargoVehicle: supportsCargo ? cargoVehicle : driver.cargoVehicle },
      select: { supportsCargo: true, cargoVehicle: true },
    });
  }

  // ---------------------------------------------------------------- helpers

  private async moveDriverOrder(
    userId: string,
    orderId: string,
    from: CargoOrderStatus,
    to: CargoOrderStatus,
    push: { title: string; body: string },
  ) {
    const driver = await this.cargoDriverFor(userId);
    const now = new Date();
    const updated = await this.prisma.cargoOrder.updateMany({
      where: { id: orderId, driverId: driver.id, status: from },
      data: {
        status: to,
        ...(to === CargoOrderStatus.IN_PROGRESS ? { startedAt: now } : {}),
        ...(to === CargoOrderStatus.COMPLETED ? { completedAt: now } : {}),
      },
    });
    if (updated.count === 0) {
      throw new ConflictException('Заказ уже изменился, обновите экран');
    }
    const order = await this.prisma.cargoOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: { passenger: { select: { fullName: true, user: { select: { phone: true, pushToken: true } } } } },
    });
    await this.notificationsService
      .sendPush(order.passenger.user.pushToken, { ...push, data: { type: 'CARGO_STATUS', orderId } })
      .catch(() => null);
    const { passenger, ...rest } = order;
    return { ...rest, passenger: { fullName: passenger.fullName, user: { phone: passenger.user.phone } } };
  }

  private notStale() {
    // Scheduled jobs stay up until their time; "now" jobs for a few hours.
    const cutoff = new Date(Date.now() - OPEN_ORDER_TTL_MS);
    return {
      OR: [
        { status: { not: CargoOrderStatus.OPEN } },
        { createdAt: { gte: cutoff } },
        { scheduledAt: { gte: cutoff } },
      ],
    };
  }

  private isStale(order: { status: CargoOrderStatus; createdAt: Date; scheduledAt: Date | null }) {
    if (order.status !== CargoOrderStatus.OPEN) {
      return false;
    }
    const cutoff = Date.now() - OPEN_ORDER_TTL_MS;
    return order.createdAt.getTime() < cutoff && (!order.scheduledAt || order.scheduledAt.getTime() < cutoff);
  }

  /** An open job nobody answered in time reads as expired, not as waiting. */
  private withExpiry<T extends { status: CargoOrderStatus; createdAt: Date; scheduledAt: Date | null }>(order: T) {
    return this.isStale(order) ? { ...order, status: CargoOrderStatus.CANCELED, expired: true } : order;
  }

  private async notifyCargoDrivers(order: {
    id: string;
    pickupAddress: string;
    dropoffAddress: string;
    price: Prisma.Decimal;
    vehicle: CargoVehicle;
  }) {
    const drivers = await this.prisma.driverProfile.findMany({
      where: { supportsCargo: true, status: DriverStatus.APPROVED },
      select: { user: { select: { pushToken: true } } },
      take: 300,
    });
    const vehicle = order.vehicle === CargoVehicle.ANY ? '' : ` · ${CARGO_VEHICLE_LABELS[order.vehicle]}`;
    await Promise.all(
      drivers.map((driver) =>
        this.notificationsService
          .sendPush(driver.user.pushToken, {
            title: `Грузовой заказ: ${money(order.price)} ₸${vehicle}`,
            body: `${order.pickupAddress} → ${order.dropoffAddress}`,
            data: { type: 'CARGO_NEW', orderId: order.id },
            priority: 'high',
          })
          .catch(() => null),
      ),
    );
  }

  private async pushDrivers(
    driverIds: string[],
    payload: { title: string; body: string; data: Record<string, unknown> },
  ) {
    if (driverIds.length === 0) {
      return;
    }
    const drivers = await this.prisma.driverProfile.findMany({
      where: { id: { in: driverIds } },
      select: { user: { select: { pushToken: true } } },
    });
    await Promise.all(
      drivers.map((driver) =>
        this.notificationsService.sendPush(driver.user.pushToken, payload).catch(() => null),
      ),
    );
  }
}

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}
