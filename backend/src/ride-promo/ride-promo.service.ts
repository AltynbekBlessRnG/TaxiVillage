import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DriverBonusKind,
  Prisma,
  PromoPayoutStatus,
  RidePromoState,
  RideStatus,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * "Every second ride free": a passenger's ride is free when their previous
 * counted ride was a completed paid one, up to maxFreeRides per passenger.
 * The free part (up to freeRideCap) is paid by Zhetysu Go to the driver on
 * Kaspi, so every free ride is checked for abuse before it is owed.
 */

const SETTINGS_ID = 'free-ride';
const BONUS_SETTINGS_ID = 'driver-bonus';
/** Kazakhstan is on UTC+5 all year. */
const LOCAL_OFFSET_MS = 5 * 60 * 60 * 1000;
const MIN_ROUTE_KM = 0.5;
const MIN_DURATION_MS = 3 * 60 * 1000;
const PAIR_DAILY_LIMIT = 2;
const DROPOFF_TOLERANCE_KM = 1;

const ACTIVE_RIDE_STATUSES: RideStatus[] = [
  RideStatus.SEARCHING_DRIVER,
  RideStatus.DRIVER_ASSIGNED,
  RideStatus.ON_THE_WAY,
  RideStatus.DRIVER_ARRIVED,
  RideStatus.IN_PROGRESS,
];
/** Completed free rides: each one used up one of the passenger's free rides. */
const FREE_USED_STATES: RidePromoState[] = [
  RidePromoState.FREE_DONE,
  RidePromoState.FREE_REVIEW,
  RidePromoState.FREE_REJECTED,
];
/** Free rides whose money counts against the budget. */
const FREE_SPENT_STATES: RidePromoState[] = [
  RidePromoState.FREE_DONE,
  RidePromoState.FREE_REVIEW,
];

type Db = Prisma.TransactionClient | PrismaService;

export type RidePromoSettingsValue = {
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  freeRideCap: number;
  maxFreeRides: number;
  totalBudget: number;
  weeklyBudget: number;
};

export type PassengerPromoStatus = {
  active: boolean;
  /** The next ride will be free (up to `cap`). */
  nextFree: boolean;
  freeLeft: number;
  freeUsed: number;
  maxFree: number;
  cap: number;
  /** The passenger earned a free ride but the budget ran out. */
  budgetExhausted: boolean;
  endsAt: string | null;
};

type Point = { lat: number; lng: number };

export type DriverBonusSettingsValue = {
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  perRide: number;
  maxRidesPerDay: number;
  dailyTarget: number;
  dailyTargetBonus: number;
  totalBudget: number;
  weeklyBudget: number;
  minWithdrawal: number;
};

/** What the completion checks need to know about a ride. */
export type CompletingRide = {
  id: string;
  createdAt: Date;
  startedAt: Date | null;
  passengerId: string;
  driverId: string | null;
  promoState: RidePromoState | null;
  estimatedPrice: Prisma.Decimal | null;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  stops?: Point[];
  passenger?: { userId: string; user?: { pushToken: string | null } | null } | null;
  driver?: { userId: string; user?: { pushToken: string | null } | null } | null;
};

export function haversineKm(a: Point, b: Point) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const hasPoint = (p: Point) => p.lat !== 0 || p.lng !== 0;

/** Route length through the stops, or null when an end has no coordinates. */
export function routeKm(from: Point, to: Point, stops: Point[] = []) {
  if (!hasPoint(from) || !hasPoint(to)) {
    return null;
  }
  const points = [from, ...stops.filter(hasPoint), to];
  let km = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    km += haversineKm(points[i], points[i + 1]);
  }
  return km;
}

/** Local midnight of the day (or of that week's Monday) as a UTC instant. */
export function localDayStart(at: Date, startOfWeek = false) {
  const local = new Date(at.getTime() + LOCAL_OFFSET_MS);
  const back = startOfWeek ? (local.getUTCDay() + 6) % 7 : 0;
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back) -
      LOCAL_OFFSET_MS,
  );
}

/**
 * Runs a Serializable transaction again when Postgres aborts it for a
 * conflict with a concurrent one (P2034), which is how Serializable is meant
 * to be used.
 */
export async function withSerializableRetry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== 'P2034' || attempt >= attempts) {
        throw error;
      }
    }
  }
}

export function promoDiscountFor(cap: number, ...prices: number[]) {
  return Math.max(0, Math.min(cap, ...prices.filter((p) => p > 0)));
}

@Injectable()
export class RidePromoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async getSettings(db: Db = this.prisma): Promise<RidePromoSettingsValue> {
    const row = await db.ridePromoSettings.findUnique({ where: { id: SETTINGS_ID } });
    return {
      enabled: row?.enabled ?? false,
      startsAt: row?.startsAt ?? null,
      endsAt: row?.endsAt ?? null,
      freeRideCap: Number(row?.freeRideCap ?? 500),
      maxFreeRides: row?.maxFreeRides ?? 5,
      totalBudget: Number(row?.totalBudget ?? 150000),
      weeklyBudget: Number(row?.weeklyBudget ?? 37500),
    };
  }

  isRunning(settings: { enabled: boolean; startsAt: Date | null; endsAt: Date | null }, at: Date) {
    return (
      settings.enabled &&
      (!settings.startsAt || at >= settings.startsAt) &&
      (!settings.endsAt || at < settings.endsAt)
    );
  }

  /** Paid out or owed, plus what the free rides still on the road may cost. */
  /**
   * A completed free ride is spent in the week it finished; one still on the
   * road holds its money from the moment it was ordered.
   */
  private async spentSince(db: Db, since: Date | null) {
    const createdAt = since ? { gte: since } : undefined;
    const finishedAt = since ? { gte: since } : undefined;
    const [done, reserved] = await Promise.all([
      db.ride.aggregate({
        where: { promoState: { in: FREE_SPENT_STATES }, finishedAt },
        _sum: { promoDiscount: true },
      }),
      db.ride.aggregate({
        where: {
          promoState: RidePromoState.FREE,
          status: { in: ACTIVE_RIDE_STATUSES },
          createdAt,
        },
        _sum: { promoDiscount: true },
      }),
    ]);
    return {
      done: Number(done._sum.promoDiscount ?? 0),
      reserved: Number(reserved._sum.promoDiscount ?? 0),
    };
  }

  async getBudget(db: Db, settings: RidePromoSettingsValue, now = new Date()) {
    const weekStart = localDayStart(now, true);
    const total = await this.spentSince(db, settings.startsAt);
    const week = await this.spentSince(
      db,
      settings.startsAt && settings.startsAt > weekStart ? settings.startsAt : weekStart,
    );
    const totalLeft = settings.totalBudget - total.done - total.reserved;
    const weekLeft = settings.weeklyBudget - week.done - week.reserved;
    return {
      spentTotal: total.done,
      reservedTotal: total.reserved,
      spentWeek: week.done,
      reservedWeek: week.reserved,
      totalLeft,
      weekLeft,
      left: Math.min(totalLeft, weekLeft),
      weekStart,
    };
  }

  async getPassengerStatus(
    passengerId: string,
    db: Db = this.prisma,
    now = new Date(),
  ): Promise<PassengerPromoStatus> {
    const settings = await this.getSettings(db);
    const base = {
      maxFree: settings.maxFreeRides,
      cap: settings.freeRideCap,
      endsAt: settings.endsAt?.toISOString() ?? null,
    };
    if (!this.isRunning(settings, now)) {
      return {
        ...base,
        active: false,
        nextFree: false,
        freeLeft: 0,
        freeUsed: 0,
        budgetExhausted: false,
      };
    }

    const { paid, used } = await this.countPassengerRides(db, passengerId, settings.startsAt);
    const freeLeft = Math.max(0, settings.maxFreeRides - used);
    const earned = paid > used && freeLeft > 0;
    const budgetOk = earned
      ? (await this.getBudget(db, settings, now)).left >= settings.freeRideCap
      : true;

    return {
      ...base,
      active: true,
      nextFree: earned && budgetOk,
      freeLeft,
      freeUsed: used,
      budgetExhausted: earned && !budgetOk,
    };
  }

  /** Completed rides of this campaign: paid ones that unlocked a free ride, and free ones. */
  private async countPassengerRides(db: Db, passengerId: string, since: Date | null) {
    const createdAt = since ? { gte: since } : undefined;
    const [paid, used] = await Promise.all([
      db.ride.count({
        where: {
          passengerId,
          status: RideStatus.COMPLETED,
          promoState: RidePromoState.PAID_COUNTED,
          createdAt,
        },
      }),
      db.ride.count({
        where: {
          passengerId,
          status: RideStatus.COMPLETED,
          promoState: { in: FREE_USED_STATES },
          createdAt,
        },
      }),
    ]);
    return { paid, used };
  }

  /**
   * Whether a ride being created right now is free, and how much of it the
   * promo pays. Called inside the ride's serializable transaction so two
   * passengers cannot both take the last of the budget.
   */
  async decideOnCreate(
    db: Db,
    passengerId: string,
    route: { from: Point; to: Point; stops?: Point[] },
    price: number,
  ) {
    const status = await this.getPassengerStatus(passengerId, db);
    if (!status.nextFree) {
      return null;
    }
    const km = routeKm(route.from, route.to, route.stops);
    if (km !== null && km < MIN_ROUTE_KM) {
      return null;
    }
    return {
      promoState: RidePromoState.FREE,
      promoDiscount: new Prisma.Decimal(promoDiscountFor(status.cap, price)),
    };
  }

  /**
   * Abuse checks for a ride being completed, shared by both promos. Returns
   * what looks wrong, in words for the admin; empty means the ride is clean.
   * `routeUnknown` is separate: text-only addresses are normal here, so only
   * a free ride holds them against the ride.
   */
  async checkRide(
    db: Db,
    ride: CompletingRide,
    driverLocation: Point | null,
    now = new Date(),
  ) {
    const flags: string[] = [];
    const to = { lat: ride.toLat, lng: ride.toLng };
    const km = routeKm({ lat: ride.fromLat, lng: ride.fromLng }, to, ride.stops);
    if (km !== null && km < MIN_ROUTE_KM) {
      flags.push(`маршрут ${Math.round(km * 1000)} м, нужно от 500 м`);
    }

    const durationMs = ride.startedAt ? now.getTime() - ride.startedAt.getTime() : 0;
    if (durationMs < MIN_DURATION_MS) {
      flags.push(`поездка ${Math.max(0, Math.round(durationMs / 1000))} с, нужно от 3 мин`);
    }

    if (driverLocation && hasPoint(to)) {
      const offKm = haversineKm(driverLocation, to);
      if (offKm > DROPOFF_TOLERANCE_KM) {
        flags.push(`водитель завершил в ${offKm.toFixed(1)} км от точки назначения`);
      }
    }

    const passengerToken = ride.passenger?.user?.pushToken;
    if (
      (ride.passenger?.userId && ride.passenger.userId === ride.driver?.userId) ||
      (passengerToken && passengerToken === ride.driver?.user?.pushToken)
    ) {
      flags.push('у клиента и водителя один телефон');
    }

    if (ride.driverId) {
      const pairToday = await db.ride.count({
        where: {
          id: { not: ride.id },
          passengerId: ride.passengerId,
          driverId: ride.driverId,
          status: RideStatus.COMPLETED,
          finishedAt: { gte: localDayStart(now) },
        },
      });
      if (pairToday >= PAIR_DAILY_LIMIT) {
        flags.push('уже 2 поездки с этим водителем сегодня');
      }
    }

    return { flags, routeUnknown: km === null };
  }

  /**
   * What a completed ride means for the passenger promo. Returns null when
   * the ride is outside it.
   */
  async settleOnComplete(
    db: Db,
    ride: CompletingRide,
    finalPrice: number,
    check: { flags: string[]; routeUnknown: boolean },
  ) {
    const isFree = ride.promoState === RidePromoState.FREE;
    const settings = await this.getSettings(db);
    // A free ride stays free even if the promo was switched off on the way.
    if (!isFree && !this.isRunning(settings, ride.createdAt)) {
      return null;
    }

    const flags = [...check.flags];
    if (isFree && check.routeUnknown) {
      flags.push('у маршрута нет точек на карте');
    }
    if (!isFree && flags.length === 0) {
      // A passenger holds at most one earned free ride. Paid rides taken while
      // one waits (budget out for the week, a short hop) must not pile up into
      // a run of free rides later.
      const { paid, used } = await this.countPassengerRides(db, ride.passengerId, settings.startsAt);
      if (paid > used) {
        flags.push('бесплатная поездка уже ждёт клиента');
      }
    }

    const promoFlag = flags.length > 0 ? flags.join('; ') : null;
    if (isFree) {
      return {
        promoState: promoFlag ? RidePromoState.FREE_REVIEW : RidePromoState.FREE_DONE,
        promoDiscount: new Prisma.Decimal(
          promoDiscountFor(
            settings.freeRideCap,
            Number(ride.estimatedPrice ?? 0),
            finalPrice,
          ),
        ),
        promoFlag,
      };
    }
    return {
      promoState: promoFlag ? RidePromoState.PAID_SKIPPED : RidePromoState.PAID_COUNTED,
      promoDiscount: null,
      promoFlag,
    };
  }

  // ---- Driver bonus ----

  async getBonusSettings(db: Db = this.prisma): Promise<DriverBonusSettingsValue> {
    const row = await db.driverBonusSettings.findUnique({ where: { id: BONUS_SETTINGS_ID } });
    return {
      enabled: row?.enabled ?? false,
      startsAt: row?.startsAt ?? null,
      endsAt: row?.endsAt ?? null,
      perRide: Number(row?.perRide ?? 200),
      maxRidesPerDay: row?.maxRidesPerDay ?? 6,
      dailyTarget: row?.dailyTarget ?? 20,
      dailyTargetBonus: Number(row?.dailyTargetBonus ?? 2500),
      totalBudget: Number(row?.totalBudget ?? 120000),
      weeklyBudget: Number(row?.weeklyBudget ?? 30000),
      minWithdrawal: Number(row?.minWithdrawal ?? 2000),
    };
  }

  async getBonusBudget(db: Db, settings: DriverBonusSettingsValue, now = new Date()) {
    const weekStart = localDayStart(now, true);
    const since = (from: Date | null) => (from ? { createdAt: { gte: from } } : {});
    const [total, week] = await Promise.all([
      db.driverBonus.aggregate({ where: since(settings.startsAt), _sum: { amount: true } }),
      db.driverBonus.aggregate({
        where: since(
          settings.startsAt && settings.startsAt > weekStart ? settings.startsAt : weekStart,
        ),
        _sum: { amount: true },
      }),
    ]);
    const spentTotal = Number(total._sum.amount ?? 0);
    const spentWeek = Number(week._sum.amount ?? 0);
    const totalLeft = settings.totalBudget - spentTotal;
    const weekLeft = settings.weeklyBudget - spentWeek;
    return { spentTotal, spentWeek, totalLeft, weekLeft, left: Math.min(totalLeft, weekLeft) };
  }

  /**
   * Pays the driver for a clean completed ride: perRide for each of the first
   * maxRidesPerDay rides of the day, and dailyTargetBonus on reaching
   * dailyTarget rides. Runs inside the completion transaction; returns whether
   * the ride counts towards the day, which the caller stores on the ride.
   */
  async awardDriverBonus(
    db: Db,
    ride: { id: string; driverId: string | null },
    check: { flags: string[]; routeUnknown: boolean },
    now = new Date(),
  ) {
    const settings = await this.getBonusSettings(db);
    // Without points on the map neither the 500 m nor the drop-off check can
    // run, which would leave only "wait three minutes" between a fake ride
    // and real money.
    if (
      !ride.driverId ||
      !this.isRunning(settings, now) ||
      check.flags.length > 0 ||
      check.routeUnknown
    ) {
      return { counted: false, awarded: 0 };
    }

    // Completions by different drivers run at once; without the lock each
    // would see the same money left in the pool and all of them would pay.
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('driver-bonus-pool'))`;

    const dayStart = localDayStart(now);
    const before = await db.ride.count({
      where: {
        id: { not: ride.id },
        driverId: ride.driverId,
        driverBonusCounted: true,
        finishedAt: { gte: dayStart },
      },
    });
    const ridesToday = before + 1;
    let left = (await this.getBonusBudget(db, settings, now)).left;
    let awarded = 0;

    if (ridesToday <= settings.maxRidesPerDay && settings.perRide > 0 && left >= settings.perRide) {
      await db.driverBonus.create({
        data: {
          key: `ride:${ride.id}`,
          driverId: ride.driverId,
          kind: DriverBonusKind.RIDE,
          rideId: ride.id,
          amount: new Prisma.Decimal(settings.perRide),
        },
      });
      left -= settings.perRide;
      awarded += settings.perRide;
    }

    // ">=" so a driver who reached the target while the pool was short gets
    // it on a later ride; the key keeps it to once a day.
    const day = new Date(dayStart.getTime() + LOCAL_OFFSET_MS).toISOString().slice(0, 10);
    const dailyKey = `daily:${ride.driverId}:${day}`;
    if (
      settings.dailyTarget > 0 &&
      ridesToday >= settings.dailyTarget &&
      settings.dailyTargetBonus > 0 &&
      left >= settings.dailyTargetBonus &&
      !(await db.driverBonus.findUnique({ where: { key: dailyKey }, select: { id: true } }))
    ) {
      await db.driverBonus.create({
        data: {
          key: dailyKey,
          driverId: ride.driverId,
          kind: DriverBonusKind.DAILY_TARGET,
          rideId: ride.id,
          amount: new Prisma.Decimal(settings.dailyTargetBonus),
        },
      });
      awarded += settings.dailyTargetBonus;
    }

    return { counted: true, awarded };
  }

  // ---- Driver ----

  async getDriverSummary(driverUserId: string, now = new Date()) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { userId: driverUserId },
      select: { id: true },
    });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }
    const bonusSettings = await this.getBonusSettings();
    const dayStart = localDayStart(now);
    const [due, bonusDue, review, paid, rides, bonuses, payouts, ridesToday, earnedToday, bonusBudget] =
      await Promise.all([
        this.prisma.ride.aggregate({
          where: { driverId: driver.id, promoState: RidePromoState.FREE_DONE, promoPayoutId: null },
          _sum: { promoDiscount: true },
        }),
        this.prisma.driverBonus.aggregate({
          where: { driverId: driver.id, payoutId: null },
          _sum: { amount: true },
        }),
        this.prisma.ride.aggregate({
          where: { driverId: driver.id, promoState: RidePromoState.FREE_REVIEW },
          _sum: { promoDiscount: true },
        }),
        this.prisma.ridePromoPayout.aggregate({
          where: { driverId: driver.id, status: PromoPayoutStatus.PAID },
          _sum: { amount: true },
        }),
        this.prisma.ride.findMany({
          where: { driverId: driver.id, promoState: { in: FREE_USED_STATES } },
          select: {
            id: true,
            finishedAt: true,
            fromAddress: true,
            toAddress: true,
            promoState: true,
            promoDiscount: true,
            promoPayoutId: true,
          },
          orderBy: { finishedAt: 'desc' },
          take: 30,
        }),
        this.prisma.driverBonus.findMany({
          where: { driverId: driver.id },
          select: { id: true, createdAt: true, kind: true, amount: true, payoutId: true },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        this.prisma.ridePromoPayout.findMany({
          where: { driverId: driver.id },
          select: { id: true, createdAt: true, amount: true, status: true, paidAt: true },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
        this.prisma.ride.count({
          where: { driverId: driver.id, driverBonusCounted: true, finishedAt: { gte: dayStart } },
        }),
        this.prisma.driverBonus.aggregate({
          where: { driverId: driver.id, createdAt: { gte: dayStart } },
          _sum: { amount: true },
        }),
        this.getBonusBudget(this.prisma, bonusSettings, now),
      ]);
    return {
      due: Number(due._sum.promoDiscount ?? 0) + Number(bonusDue._sum.amount ?? 0),
      underReview: Number(review._sum.promoDiscount ?? 0),
      paidTotal: Number(paid._sum.amount ?? 0),
      rides: rides.map((r) => ({ ...r, promoDiscount: Number(r.promoDiscount ?? 0) })),
      bonuses: bonuses.map((b) => ({ ...b, amount: Number(b.amount) })),
      payouts: payouts.map((p) => ({ ...p, amount: Number(p.amount) })),
      withdrawal: (() => {
        const pending = payouts.find((p) => p.status === PromoPayoutStatus.REQUESTED);
        return {
          min: bonusSettings.minWithdrawal,
          pending: pending
            ? { id: pending.id, amount: Number(pending.amount), createdAt: pending.createdAt }
            : null,
        };
      })(),
      bonus: this.isRunning(bonusSettings, now)
        ? {
            perRide: bonusSettings.perRide,
            maxRidesPerDay: bonusSettings.maxRidesPerDay,
            dailyTarget: bonusSettings.dailyTarget,
            dailyTargetBonus: bonusSettings.dailyTargetBonus,
            ridesToday,
            earnedToday: Number(earnedToday._sum.amount ?? 0),
            weekPoolLeft: Math.max(0, bonusBudget.left),
            endsAt: bonusSettings.endsAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  // ---- Admin ----

  async getAdminOverview() {
    const settings = await this.getSettings();
    const bonusSettings = await this.getBonusSettings();
    const [budget, bonusBudget] = await Promise.all([
      this.getBudget(this.prisma, settings),
      this.getBonusBudget(this.prisma, bonusSettings),
    ]);
    const [freeRides, participants, review, dueGroups, bonusGroups, payouts, bonusCount, targetCount] =
      await Promise.all([
        this.prisma.ride.count({ where: { promoState: { in: FREE_SPENT_STATES } } }),
        this.prisma.ride.groupBy({
          by: ['passengerId'],
          where: { status: RideStatus.COMPLETED, promoState: { not: null } },
        }),
        this.prisma.ride.findMany({
          where: { promoState: RidePromoState.FREE_REVIEW },
          select: {
            id: true,
            finishedAt: true,
            fromAddress: true,
            toAddress: true,
            finalPrice: true,
            promoDiscount: true,
            promoFlag: true,
            passenger: { select: { fullName: true, user: { select: { phone: true } } } },
            driver: { select: { fullName: true, user: { select: { phone: true } } } },
          },
          orderBy: { finishedAt: 'asc' },
        }),
        this.prisma.ride.groupBy({
          by: ['driverId'],
          where: { promoState: RidePromoState.FREE_DONE, promoPayoutId: null },
          _sum: { promoDiscount: true },
          _count: { _all: true },
        }),
        this.prisma.driverBonus.groupBy({
          by: ['driverId'],
          where: { payoutId: null },
          _sum: { amount: true },
        }),
        this.prisma.ridePromoPayout.findMany({
          include: { driver: { select: { fullName: true, user: { select: { phone: true } } } } },
          // Open withdrawal requests first, oldest first: they are the queue.
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
          take: 50,
        }),
        this.prisma.driverBonus.count({ where: { kind: DriverBonusKind.RIDE } }),
        this.prisma.driverBonus.count({ where: { kind: DriverBonusKind.DAILY_TARGET } }),
      ]);

    const due = new Map<string, { freeRides: number; compensation: number; bonus: number }>();
    for (const g of dueGroups) {
      if (!g.driverId) continue;
      due.set(g.driverId, {
        freeRides: g._count._all,
        compensation: Number(g._sum.promoDiscount ?? 0),
        bonus: 0,
      });
    }
    for (const g of bonusGroups) {
      const row = due.get(g.driverId) ?? { freeRides: 0, compensation: 0, bonus: 0 };
      row.bonus = Number(g._sum.amount ?? 0);
      due.set(g.driverId, row);
    }
    const drivers = await this.prisma.driverProfile.findMany({
      where: { id: { in: [...due.keys()] } },
      select: { id: true, fullName: true, user: { select: { phone: true } } },
    });
    const driverById = new Map(drivers.map((d) => [d.id, d]));

    return {
      settings,
      running: this.isRunning(settings, new Date()),
      budget,
      freeRides,
      participants: participants.length,
      bonusSettings,
      bonusRunning: this.isRunning(bonusSettings, new Date()),
      bonusBudget,
      bonusRides: bonusCount,
      bonusTargets: targetCount,
      review: review.map((r) => ({
        ...r,
        finalPrice: Number(r.finalPrice ?? 0),
        promoDiscount: Number(r.promoDiscount ?? 0),
      })),
      payoutsDue: [...due.entries()]
        .map(([driverId, row]) => ({
          driverId,
          fullName: driverById.get(driverId)?.fullName ?? null,
          phone: driverById.get(driverId)?.user.phone ?? '',
          rides: row.freeRides,
          compensation: row.compensation,
          bonus: row.bonus,
          amount: row.compensation + row.bonus,
        }))
        .filter((row) => row.amount > 0)
        .sort((a, b) => b.amount - a.amount),
      withdrawalRequests: payouts
        .filter((p) => p.status === PromoPayoutStatus.REQUESTED)
        .map((p) => ({ ...p, amount: Number(p.amount) }))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
      payouts: payouts
        .filter((p) => p.status === PromoPayoutStatus.PAID)
        .map((p) => ({ ...p, amount: Number(p.amount) })),
    };
  }

  async updateSettings(data: Partial<{
    enabled: boolean;
    startsAt: string | null;
    endsAt: string | null;
    freeRideCap: number;
    maxFreeRides: number;
    totalBudget: number;
    weeklyBudget: number;
  }>) {
    const values = {
      enabled: data.enabled,
      startsAt: toDate(data.startsAt),
      endsAt: toDate(data.endsAt),
      freeRideCap: data.freeRideCap,
      maxFreeRides: data.maxFreeRides,
      totalBudget: data.totalBudget,
      weeklyBudget: data.weeklyBudget,
    };
    // Turning the promo on without a start date would make it start counting
    // rides from whenever, so the first switch-on pins the start to now.
    const existing = await this.prisma.ridePromoSettings.findUnique({ where: { id: SETTINGS_ID } });
    if (values.enabled && values.startsAt === undefined && !existing?.startsAt) {
      values.startsAt = new Date();
    }
    await this.prisma.ridePromoSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...values },
      update: values,
    });
    return this.getSettings();
  }

  async updateBonusSettings(data: Partial<{
    enabled: boolean;
    startsAt: string | null;
    endsAt: string | null;
    perRide: number;
    maxRidesPerDay: number;
    dailyTarget: number;
    dailyTargetBonus: number;
    totalBudget: number;
    weeklyBudget: number;
    minWithdrawal: number;
  }>) {
    const values = {
      ...data,
      startsAt: toDate(data.startsAt),
      endsAt: toDate(data.endsAt),
    };
    const existing = await this.prisma.driverBonusSettings.findUnique({
      where: { id: BONUS_SETTINGS_ID },
    });
    if (values.enabled && values.startsAt === undefined && !existing?.startsAt) {
      values.startsAt = new Date();
    }
    await this.prisma.driverBonusSettings.upsert({
      where: { id: BONUS_SETTINGS_ID },
      create: { id: BONUS_SETTINGS_ID, ...values },
      update: values,
    });
    return this.getBonusSettings();
  }

  async reviewRide(rideId: string, approve: boolean) {
    const result = await this.prisma.ride.updateMany({
      where: { id: rideId, promoState: RidePromoState.FREE_REVIEW },
      data: {
        promoState: approve ? RidePromoState.FREE_DONE : RidePromoState.FREE_REJECTED,
      },
    });
    if (result.count === 0) {
      throw new BadRequestException('Поездка не ждёт проверки');
    }
    return { success: true };
  }

  /**
   * Records a Kaspi transfer covering everything the driver is owed now: free
   * ride compensation and bonuses.
   */
  async createPayout(driverId: string, expectedAmount?: number, note?: string) {
    return withSerializableRetry(() => this.prisma.$transaction(
      async (tx) => {
        const [rides, bonuses] = await Promise.all([
          tx.ride.findMany({
            where: { driverId, promoState: RidePromoState.FREE_DONE, promoPayoutId: null },
            select: { id: true, promoDiscount: true },
          }),
          tx.driverBonus.findMany({
            where: { driverId, payoutId: null },
            select: { id: true, amount: true },
          }),
        ]);
        const amount =
          rides.reduce((sum, r) => sum + Number(r.promoDiscount ?? 0), 0) +
          bonuses.reduce((sum, b) => sum + Number(b.amount), 0);
        if (amount <= 0) {
          throw new BadRequestException('Этому водителю нечего выплачивать');
        }
        // The admin confirmed a figure they saw and transferred; anything
        // earned since then must not be marked paid without being sent.
        if (expectedAmount !== undefined && Math.round(expectedAmount) !== Math.round(amount)) {
          throw new ConflictException(
            `Сумма изменилась: сейчас к выплате ${Math.round(amount)} ₸. Обновите страницу и проверьте перевод`,
          );
        }
        const payout = await tx.ridePromoPayout.create({
          data: {
            driverId,
            amount: new Prisma.Decimal(amount),
            note: note || null,
            status: PromoPayoutStatus.PAID,
            paidAt: new Date(),
          },
        });
        await tx.ride.updateMany({
          where: { id: { in: rides.map((r) => r.id) } },
          data: { promoPayoutId: payout.id },
        });
        await tx.driverBonus.updateMany({
          where: { id: { in: bonuses.map((b) => b.id) } },
          data: { payoutId: payout.id },
        });
        return { id: payout.id, amount, rides: rides.length, bonuses: bonuses.length };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ));
  }

  // ---- Withdrawals ----

  /**
   * The driver asks for everything they have earned so far. The rides and
   * bonuses are tied to the request at once, so what is earned afterwards
   * goes into the next one and the admin transfers exactly this amount.
   */
  async requestWithdrawal(driverUserId: string) {
    const driver = await this.prisma.driverProfile.findUnique({
      where: { userId: driverUserId },
      select: { id: true },
    });
    if (!driver) {
      throw new NotFoundException('Driver profile not found');
    }
    const { minWithdrawal } = await this.getBonusSettings();
    return withSerializableRetry(() => this.prisma.$transaction(
      async (tx) => {
        const open = await tx.ridePromoPayout.findFirst({
          where: { driverId: driver.id, status: PromoPayoutStatus.REQUESTED },
          select: { id: true },
        });
        if (open) {
          throw new ConflictException('Прошлая заявка на вывод ещё не выплачена');
        }
        const [rides, bonuses] = await Promise.all([
          tx.ride.findMany({
            where: { driverId: driver.id, promoState: RidePromoState.FREE_DONE, promoPayoutId: null },
            select: { id: true, promoDiscount: true },
          }),
          tx.driverBonus.findMany({
            where: { driverId: driver.id, payoutId: null },
            select: { id: true, amount: true },
          }),
        ]);
        const amount =
          rides.reduce((sum, r) => sum + Number(r.promoDiscount ?? 0), 0) +
          bonuses.reduce((sum, b) => sum + Number(b.amount), 0);
        if (amount < minWithdrawal || amount <= 0) {
          throw new BadRequestException(`Вывести можно от ${Math.round(minWithdrawal)} ₸`);
        }
        const payout = await tx.ridePromoPayout.create({
          data: {
            driverId: driver.id,
            amount: new Prisma.Decimal(amount),
            status: PromoPayoutStatus.REQUESTED,
          },
        });
        await tx.ride.updateMany({
          where: { id: { in: rides.map((r) => r.id) } },
          data: { promoPayoutId: payout.id },
        });
        await tx.driverBonus.updateMany({
          where: { id: { in: bonuses.map((b) => b.id) } },
          data: { payoutId: payout.id },
        });
        return { id: payout.id, amount, createdAt: payout.createdAt };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ));
  }

  /** The admin sent the money: close the request and tell the driver. */
  async markWithdrawalPaid(payoutId: string, note?: string) {
    const result = await this.prisma.ridePromoPayout.updateMany({
      where: { id: payoutId, status: PromoPayoutStatus.REQUESTED },
      data: { status: PromoPayoutStatus.PAID, paidAt: new Date(), note: note || undefined },
    });
    if (result.count === 0) {
      throw new BadRequestException('Заявка уже закрыта');
    }
    const payout = await this.prisma.ridePromoPayout.findUniqueOrThrow({
      where: { id: payoutId },
      select: { amount: true, driver: { select: { user: { select: { pushToken: true } } } } },
    });
    void this.notificationsService
      .sendPush(payout.driver.user.pushToken, {
        title: `Деньги отправлены: ${Math.round(Number(payout.amount))} ₸`,
        body: 'Бонусы и бесплатные поездки переведены вам на карту.',
        data: { type: 'PROMO_PAYOUT' },
      })
      .catch(() => undefined);
    return { success: true };
  }

  /**
   * Turns a request down: the rides and bonuses go back to "earned", so the
   * driver can ask again once whatever was wrong is sorted out.
   */
  async rejectWithdrawal(payoutId: string, reason?: string) {
    const payout = await this.prisma.$transaction(async (tx) => {
      // Hold the row until it is gone: a bank answer marking it paid at the
      // same moment must either land first (and stop the reject) or wait.
      await tx.$queryRaw`SELECT id FROM "RidePromoPayout" WHERE id = ${payoutId} FOR UPDATE`;
      const existing = await tx.ridePromoPayout.findFirst({
        where: { id: payoutId, status: PromoPayoutStatus.REQUESTED },
        select: { id: true, driver: { select: { user: { select: { pushToken: true } } } } },
      });
      if (!existing) {
        throw new BadRequestException('Заявка уже закрыта');
      }
      await tx.ride.updateMany({ where: { promoPayoutId: payoutId }, data: { promoPayoutId: null } });
      await tx.driverBonus.updateMany({ where: { payoutId }, data: { payoutId: null } });
      await tx.ridePromoPayout.delete({ where: { id: payoutId } });
      return existing;
    });
    void this.notificationsService
      .sendPush(payout.driver.user.pushToken, {
        title: 'Заявка на вывод отклонена',
        body: reason || 'Напишите в поддержку, чтобы узнать причину.',
        data: { type: 'PROMO_PAYOUT' },
      })
      .catch(() => undefined);
    return { success: true };
  }
}

/** undefined leaves a date as it is; null or "" clears it. */
function toDate(value: string | null | undefined) {
  if (value === undefined) return undefined;
  return value ? new Date(value) : null;
}
