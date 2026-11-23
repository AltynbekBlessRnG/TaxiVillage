import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Kazakhstan is on UTC+5 all year; days are counted in local time (the SQL says '5 hours' too). */
const LOCAL_OFFSET_HOURS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export type LaunchDay = {
  day: string;
  rides: number;
  drivers: number;
  passengers: number;
  newPassengers: number;
  /** Came back and paid themselves: the number that says the promo worked. */
  returningPaid: number;
  promoSpent: number;
};

/**
 * Three numbers per day to decide whether the launch promo is worth its
 * money: rides, drivers who drove, passengers who came back and paid.
 * Read-only, straight from the rides and bonuses already stored.
 */
@Injectable()
export class LaunchMetricsService {
  constructor(private readonly prisma: PrismaService) {}

  async daily(days = 14) {
    const span = Math.min(Math.max(Math.trunc(days) || 14, 1), 90);
    const today = localDay(new Date());
    const since = addDays(today, -(span - 1));

    const rideRows = await this.prisma.$queryRaw<
      Array<{
        day: Date;
        rides: number;
        drivers: number;
        passengers: number;
        new_passengers: number;
        returning_paid: number;
        free_ride_cost: number;
      }>
    >`
      WITH done AS (
        SELECT r."passengerId", r."driverId", r."promoState", r."promoDiscount",
               (r."finishedAt" + interval '5 hours')::date AS day
        FROM "Ride" r
        WHERE r.status = 'COMPLETED' AND r."finishedAt" IS NOT NULL
      ),
      first_ride AS (
        SELECT "passengerId", min(day) AS first_day FROM done GROUP BY "passengerId"
      )
      SELECT d.day,
             count(*)::int AS rides,
             count(DISTINCT d."driverId")::int AS drivers,
             count(DISTINCT d."passengerId")::int AS passengers,
             count(DISTINCT d."passengerId") FILTER (WHERE f.first_day = d.day)::int AS new_passengers,
             count(DISTINCT d."passengerId") FILTER (
               WHERE f.first_day < d.day
                 AND (d."promoState" IS NULL OR d."promoState" IN ('PAID_COUNTED', 'PAID_SKIPPED'))
             )::int AS returning_paid,
             coalesce(sum(d."promoDiscount") FILTER (WHERE d."promoState" = 'FREE_DONE'), 0)::float AS free_ride_cost
      FROM done d
      JOIN first_ride f ON f."passengerId" = d."passengerId"
      WHERE d.day >= ${since}::date
      GROUP BY d.day
    `;

    const bonusRows = await this.prisma.$queryRaw<Array<{ day: Date; amount: number }>>`
      SELECT (b."createdAt" + interval '5 hours')::date AS day,
             coalesce(sum(b.amount), 0)::float AS amount
      FROM "DriverBonus" b
      WHERE b."createdAt" >= ${since}::date - interval '5 hours'
      GROUP BY 1
    `;

    const byDay = new Map<string, LaunchDay>();
    for (let i = 0; i < span; i += 1) {
      const day = addDays(today, -i);
      byDay.set(day, {
        day,
        rides: 0,
        drivers: 0,
        passengers: 0,
        newPassengers: 0,
        returningPaid: 0,
        promoSpent: 0,
      });
    }
    for (const row of rideRows) {
      const entry = byDay.get(isoDay(row.day));
      if (!entry) continue;
      entry.rides = Number(row.rides);
      entry.drivers = Number(row.drivers);
      entry.passengers = Number(row.passengers);
      entry.newPassengers = Number(row.new_passengers);
      entry.returningPaid = Number(row.returning_paid);
      entry.promoSpent += Number(row.free_ride_cost);
    }
    for (const row of bonusRows) {
      const entry = byDay.get(isoDay(row.day));
      if (entry) entry.promoSpent += Number(row.amount);
    }

    const list = [...byDay.values()];
    return {
      days: list,
      week: sumDays(list.slice(0, 7)),
      previousWeek: list.length >= 14 ? sumDays(list.slice(7, 14)) : null,
    };
  }
}

function sumDays(days: LaunchDay[]) {
  return days.reduce(
    (acc, d) => ({
      rides: acc.rides + d.rides,
      newPassengers: acc.newPassengers + d.newPassengers,
      returningPaid: acc.returningPaid + d.returningPaid,
      promoSpent: acc.promoSpent + d.promoSpent,
      // Drivers are people, not a sum of days: the busiest day stands in.
      maxDrivers: Math.max(acc.maxDrivers, d.drivers),
    }),
    { rides: 0, newPassengers: 0, returningPaid: 0, promoSpent: 0, maxDrivers: 0 },
  );
}

export function localDay(at: Date) {
  return new Date(at.getTime() + LOCAL_OFFSET_HOURS * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(day: string, delta: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
}

function isoDay(value: Date | string) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}
