import React, { useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';

interface Day {
  day: string;
  rides: number;
  drivers: number;
  passengers: number;
  newPassengers: number;
  returningPaid: number;
  promoSpent: number;
}

interface Week {
  rides: number;
  newPassengers: number;
  returningPaid: number;
  promoSpent: number;
  maxDrivers: number;
}

interface Daily {
  days: Day[];
  week: Week;
  previousWeek: Week | null;
}

const money = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ₸`;
const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });

/** "+12 к прошлой неделе" under a weekly number; nothing when there is no past week. */
function Trend({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return null;
  const diff = now - before;
  const text = diff === 0 ? 'как на прошлой неделе' : `${diff > 0 ? '+' : '−'}${Math.abs(Math.round(diff)).toLocaleString('ru-RU')} к прошлой неделе`;
  return <p className={`trend ${diff > 0 ? 'trend-up' : diff < 0 ? 'trend-down' : ''}`}>{text}</p>;
}

/**
 * Whether the launch promo pays off, in three numbers a day. The one that
 * matters most: passengers who came back and paid for the ride themselves.
 */
export const LaunchMetrics: React.FC<{ client: AxiosInstance }> = ({ client }) => {
  const [data, setData] = useState<Daily | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    client
      .get('/admin/ride-promo/daily', { params: { days: 14 } })
      .then((res) => setData(res.data))
      .catch(() => setFailed(true));
  }, [client]);

  if (failed) {
    return (
      <section className="card">
        <h2>Как идёт запуск</h2>
        <p className="muted">Не удалось загрузить цифры. Обновите страницу.</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="card">
        <p className="muted">Загрузка…</p>
      </section>
    );
  }

  const { week, previousWeek } = data;
  const maxRides = Math.max(1, ...data.days.map((d) => d.rides));
  const tiles: Array<[string, string, number, number | undefined, boolean?]> = [
    ['Вернулись и заплатили сами', String(week.returningPaid), week.returningPaid, previousWeek?.returningPaid, true],
    ['Поездок', String(week.rides), week.rides, previousWeek?.rides],
    ['Водителей в лучший день', String(week.maxDrivers), week.maxDrivers, previousWeek?.maxDrivers],
    ['Потрачено на акции', money(week.promoSpent), week.promoSpent, previousWeek?.promoSpent],
  ];

  return (
    <section className="card">
      <h2>Как идёт запуск — последние 7 дней</h2>
      <p className="muted">
        Главная цифра — <strong>сколько клиентов вернулись и заплатили сами</strong>, без бесплатной поездки.
        Растёт — акция работает. Не растёт неделю — деньги уходят зря, акцию можно выключить ниже.
      </p>
      <div className="stats-grid stats-grid-4">
        {tiles.map(([label, value, now, before, main]) => (
          <div className={`stat-card ${main ? 'stat-card-main' : ''}`} key={label}>
            <div className="stat-content">
              <p className="stat-value">{value}</p>
              <p className="stat-label">{label}</p>
              <Trend now={now} before={before} />
            </div>
          </div>
        ))}
      </div>

      <h3>По дням</h3>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>День</th>
              <th>Поездок</th>
              <th>Водителей возили</th>
              <th>Новых клиентов</th>
              <th>Вернулись и заплатили</th>
              <th>Потрачено на акции</th>
            </tr>
          </thead>
          <tbody>
            {data.days.map((d) => (
              <tr key={d.day}>
                <td>{dayLabel(d.day)}</td>
                <td>
                  <div className="bar-cell">
                    <span className="bar" style={{ width: `${Math.round((d.rides / maxRides) * 90)}px` }} />
                    <span>{d.rides}</span>
                  </div>
                </td>
                <td>{d.drivers}</td>
                <td>{d.newPassengers}</td>
                <td>
                  <strong>{d.returningPaid}</strong>
                </td>
                <td>{money(d.promoSpent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
