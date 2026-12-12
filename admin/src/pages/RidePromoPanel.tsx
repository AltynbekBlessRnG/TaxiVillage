import React, { useCallback, useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { LaunchMetrics } from './LaunchMetrics';

interface Settings {
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  cashbackCap: number;
  maxCashbacks: number;
  totalBudget: number;
  weeklyBudget: number;
  minWithdrawal: number;
}

interface BonusSettings {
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
}

interface Person {
  fullName?: string | null;
  user: { phone: string };
}

interface Overview {
  settings: Settings;
  running: boolean;
  budget: {
    spentTotal: number;
    reservedTotal: number;
    spentWeek: number;
    reservedWeek: number;
    totalLeft: number;
    weekLeft: number;
  };
  cashbackRides: number;
  participants: number;
  bonusSettings: BonusSettings;
  bonusRunning: boolean;
  bonusBudget: { spentTotal: number; spentWeek: number; totalLeft: number; weekLeft: number };
  bonusRides: number;
  bonusTargets: number;
  review: Array<{
    id: string;
    finishedAt: string | null;
    fromAddress: string;
    toAddress: string;
    finalPrice: number;
    promoCashback: number;
    promoFlag: string | null;
    passenger: Person | null;
    driver: Person | null;
  }>;
  payoutsDue: Array<{
    driverId: string;
    fullName: string | null;
    phone: string;
    amount: number;
  }>;
  /** Missing on a server from before withdrawals. */
  withdrawalRequests?: Array<{
    id: string;
    createdAt: string;
    amount: number;
    driver: Person;
  }>;
  payouts: Array<{
    id: string;
    createdAt: string;
    amount: number;
    note: string | null;
    driver: Person;
  }>;
  /** Passengers asking for their cashback on Kaspi, oldest first. */
  cashbackRequests: CashbackPayout[];
  cashbackPaid: CashbackPayout[];
}

interface CashbackPayout {
  id: string;
  createdAt: string;
  paidAt: string | null;
  amount: number;
  kaspiPhone: string;
  passenger: Person;
}

const money = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ₸`;
const dateTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
/** ISO → the value a datetime-local input takes, in the admin's own time zone. */
const toLocalInput = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const statusOf = (s: { enabled: boolean; startsAt: string | null }, running: boolean) =>
  !s.enabled
    ? 'Выключена'
    : running
      ? 'Идёт'
      : s.startsAt && new Date(s.startsAt) > new Date()
        ? 'Ещё не началась'
        : 'Закончилась';

/** A labelled input bound to one field of a settings form. */
function Field<T>(props: {
  label: string;
  form: T;
  field: keyof T;
  setForm: (next: T) => void;
  type?: 'number' | 'datetime';
}) {
  const { label, form, field, setForm, type = 'number' } = props;
  const value = form[field] as unknown;
  return (
    <label>
      {label}
      {type === 'datetime' ? (
        <input
          className="input"
          type="datetime-local"
          value={toLocalInput((value as string | null) ?? null)}
          onChange={(e) =>
            setForm({ ...form, [field]: e.target.value ? new Date(e.target.value).toISOString() : null })
          }
        />
      ) : (
        <input
          className="input"
          type="number"
          min={0}
          value={Number(value)}
          onChange={(e) => setForm({ ...form, [field]: Number(e.target.value) })}
        />
      )}
    </label>
  );
}

const errorText = (error: any, fallback: string) => {
  const message = error?.response?.data?.message || fallback;
  return Array.isArray(message) ? message.join(', ') : String(message);
};

export const RidePromoPanel: React.FC<{ client: AxiosInstance }> = ({ client }) => {
  const [data, setData] = useState<Overview | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [bonusForm, setBonusForm] = useState<BonusSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await client.get('/admin/ride-promo');
    setData(res.data);
    setForm(res.data.settings);
    setBonusForm(res.data.bonusSettings);
  }, [client]);

  useEffect(() => {
    load().catch(() => null);
  }, [load]);

  const save = async (patch: Partial<Settings> | Partial<BonusSettings>, path = '/admin/ride-promo') => {
    setSaving(true);
    try {
      await client.patch(path, patch);
      await load();
    } catch (error) {
      window.alert(errorText(error, 'Не удалось сохранить'));
    } finally {
      setSaving(false);
    }
  };

  const review = async (rideId: string, approve: boolean) => {
    try {
      await client.post(`/admin/ride-promo/rides/${rideId}/review`, { approve });
      await load();
    } catch (error) {
      window.alert(errorText(error, 'Не удалось сохранить решение'));
    }
  };

  const pay = async (row: Overview['payoutsDue'][number]) => {
    const ok = window.confirm(
      `Перевели ${money(row.amount)} на Kaspi ${row.phone} (${row.fullName || 'водитель'})?`,
    );
    if (!ok) return;
    try {
      await client.post('/admin/ride-promo/payouts', { driverId: row.driverId, amount: row.amount });
      await load();
    } catch (error) {
      window.alert(errorText(error, 'Не удалось отметить выплату'));
    }
  };

  const decide = async (
    request: NonNullable<Overview['withdrawalRequests']>[number],
    action: 'paid' | 'reject',
  ) => {
    const who = `${request.driver.fullName || 'водитель'}, ${request.driver.user.phone}`;
    if (action === 'paid') {
      if (!window.confirm(`Перевели ${money(request.amount)} (${who})?`)) return;
    }
    const note =
      action === 'reject'
        ? window.prompt(`Отклонить заявку ${money(request.amount)} (${who})? Причина для водителя:`, '')
        : undefined;
    if (action === 'reject' && note === null) return;
    try {
      await client.post(`/admin/ride-promo/payouts/${request.id}/${action}`, { note: note || undefined });
      await load();
    } catch (error) {
      window.alert(errorText(error, 'Не удалось сохранить'));
    }
  };

  const decideCashback = async (request: CashbackPayout, action: 'paid' | 'reject') => {
    const who = `${request.passenger.fullName || 'клиент'}, Kaspi ${request.kaspiPhone}`;
    if (action === 'paid') {
      if (!window.confirm(`Перевели ${money(request.amount)} (${who})?`)) return;
    }
    const note =
      action === 'reject'
        ? window.prompt(`Отклонить заявку ${money(request.amount)} (${who})? Причина для клиента:`, '')
        : undefined;
    if (action === 'reject' && note === null) return;
    try {
      await client.post(`/admin/ride-promo/cashback/${request.id}/${action}`, { note: note || undefined });
      await load();
    } catch (error) {
      window.alert(errorText(error, 'Не удалось сохранить'));
    }
  };

  if (!data || !form || !bonusForm) {
    return <section className="card"><p className="muted">Загрузка…</p></section>;
  }

  const { budget, settings } = data;
  const status = statusOf(settings, data.running);
  const bonus = data.bonusSettings;

  return (
    <>
      <LaunchMetrics client={client} />
      <section className="card">
        <div className="section-heading">
          <div>
            <h2>Клиентам: кэшбэк за каждую 2-ю поездку</h2>
            <p className="muted">
              Статус: <strong>{status}</strong>. Клиент платит водителю полную цену, а мы возвращаем до{' '}
              {money(settings.cashbackCap)} на его бонусный баланс, не больше {settings.maxCashbacks} раз на
              клиента. Вывод на Kaspi от {money(settings.minWithdrawal)}.
            </p>
          </div>
          <button
            className={`button ${settings.enabled ? '' : 'button-primary'}`}
            disabled={saving}
            onClick={() => void save({ enabled: !settings.enabled })}
          >
            {settings.enabled ? 'Выключить акцию' : 'Включить акцию'}
          </button>
        </div>

        <div className="stats-grid">
          {[
            ['Потрачено всего', `${money(budget.spentTotal)} из ${money(settings.totalBudget)}`],
            ['Потрачено за неделю', `${money(budget.spentWeek)} из ${money(settings.weeklyBudget)}`],
            ['Осталось на неделю', money(Math.max(0, budget.weekLeft))],
            ['Кэшбэк в пути', money(budget.reservedTotal)],
            ['Поездок с кэшбэком', data.cashbackRides],
            ['Клиентов в акции', data.participants],
          ].map(([label, value]) => (
            <div className="stat-card" key={String(label)}>
              <div className="stat-content">
                <p className="stat-value">{value}</p>
                <p className="stat-label">{label}</p>
              </div>
            </div>
          ))}
        </div>

        <h3>Настройки</h3>
        <div className="promo-settings">
          <Field label="Начало" form={form} field="startsAt" setForm={setForm} type="datetime" />
          <Field label="Конец" form={form} field="endsAt" setForm={setForm} type="datetime" />
          <Field label="Кэшбэк до, ₸" form={form} field="cashbackCap" setForm={setForm} />
          <Field label="Кэшбэков на клиента" form={form} field="maxCashbacks" setForm={setForm} />
          <Field label="Бюджет всего, ₸" form={form} field="totalBudget" setForm={setForm} />
          <Field label="Бюджет в неделю, ₸" form={form} field="weeklyBudget" setForm={setForm} />
          <Field label="Вывод от, ₸" form={form} field="minWithdrawal" setForm={setForm} />
        </div>
        <button
          className="button button-primary"
          disabled={saving}
          onClick={() =>
            void save({
              startsAt: form.startsAt,
              endsAt: form.endsAt,
              cashbackCap: form.cashbackCap,
              maxCashbacks: form.maxCashbacks,
              totalBudget: form.totalBudget,
              weeklyBudget: form.weeklyBudget,
              minWithdrawal: form.minWithdrawal,
            })
          }
        >
          Сохранить настройки
        </button>
      </section>

      <section className="card">
        <div className="section-heading">
          <div>
            <h2>Бонус водителям</h2>
            <p className="muted">
              Статус: <strong>{statusOf(bonus, data.bonusRunning)}</strong>. +{money(bonus.perRide)} за
              каждую из первых {bonus.maxRidesPerDay} поездок в день и +{money(bonus.dailyTargetBonus)} за{' '}
              {bonus.dailyTarget} поездок в день. Поездки проверяются так же, как поездки с кэшбэком.
            </p>
          </div>
          <button
            className={`button ${bonus.enabled ? '' : 'button-primary'}`}
            disabled={saving}
            onClick={() => void save({ enabled: !bonus.enabled }, '/admin/driver-bonus')}
          >
            {bonus.enabled ? 'Выключить бонус' : 'Включить бонус'}
          </button>
        </div>

        <div className="stats-grid">
          {[
            ['Начислено всего', `${money(data.bonusBudget.spentTotal)} из ${money(bonus.totalBudget)}`],
            ['Начислено за неделю', `${money(data.bonusBudget.spentWeek)} из ${money(bonus.weeklyBudget)}`],
            ['Осталось на неделю', money(Math.max(0, data.bonusBudget.weekLeft))],
            ['Поездок с бонусом', data.bonusRides],
            [`Дней с ${bonus.dailyTarget} поездками`, data.bonusTargets],
          ].map(([label, value]) => (
            <div className="stat-card" key={String(label)}>
              <div className="stat-content">
                <p className="stat-value">{value}</p>
                <p className="stat-label">{label}</p>
              </div>
            </div>
          ))}
        </div>

        <h3>Настройки</h3>
        <div className="promo-settings">
          <Field label="Начало" form={bonusForm} field="startsAt" setForm={setBonusForm} type="datetime" />
          <Field label="Конец" form={bonusForm} field="endsAt" setForm={setBonusForm} type="datetime" />
          <Field label="За поездку, ₸" form={bonusForm} field="perRide" setForm={setBonusForm} />
          <Field label="Поездок с бонусом в день" form={bonusForm} field="maxRidesPerDay" setForm={setBonusForm} />
          <Field label="Цель, поездок в день" form={bonusForm} field="dailyTarget" setForm={setBonusForm} />
          <Field label="За цель, ₸" form={bonusForm} field="dailyTargetBonus" setForm={setBonusForm} />
          <Field label="Бюджет всего, ₸" form={bonusForm} field="totalBudget" setForm={setBonusForm} />
          <Field label="Бюджет в неделю, ₸" form={bonusForm} field="weeklyBudget" setForm={setBonusForm} />
          <Field label="Вывод от, ₸" form={bonusForm} field="minWithdrawal" setForm={setBonusForm} />
        </div>
        <button
          className="button button-primary"
          disabled={saving}
          onClick={() =>
            void save(
              {
                startsAt: bonusForm.startsAt,
                endsAt: bonusForm.endsAt,
                perRide: bonusForm.perRide,
                maxRidesPerDay: bonusForm.maxRidesPerDay,
                dailyTarget: bonusForm.dailyTarget,
                dailyTargetBonus: bonusForm.dailyTargetBonus,
                totalBudget: bonusForm.totalBudget,
                weeklyBudget: bonusForm.weeklyBudget,
                minWithdrawal: bonusForm.minWithdrawal,
              },
              '/admin/driver-bonus',
            )
          }
        >
          Сохранить настройки
        </button>
      </section>

      <section className="card">
        <h2>Кэшбэк клиентам: заявки на вывод</h2>
        <p className="muted">
          Клиент нажал «Вывести на Kaspi». Переведите сумму на указанный номер Kaspi и нажмите «Выплачено»,
          клиенту придёт уведомление. Отклонённая заявка возвращает деньги на его бонусный баланс.
        </p>
        {data.cashbackRequests.length === 0 ? (
          <p className="muted">Новых заявок нет.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Когда</th>
                <th>Клиент</th>
                <th>Перевести на Kaspi</th>
                <th>Сумма</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.cashbackRequests.map((request) => (
                <tr key={request.id}>
                  <td>{dateTime(request.createdAt)}</td>
                  <td>
                    {request.passenger.fullName || '—'}
                    <br />
                    {request.passenger.user.phone}
                  </td>
                  <td><strong>{request.kaspiPhone}</strong></td>
                  <td><strong>{money(request.amount)}</strong></td>
                  <td>
                    <button className="button button-primary" onClick={() => void decideCashback(request, 'paid')}>
                      Выплачено
                    </button>{' '}
                    <button className="button" onClick={() => void decideCashback(request, 'reject')}>
                      Отклонить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.withdrawalRequests ? (
        <section className="card">
          <h2>Водителям: заявки на вывод бонусов</h2>
          <p className="muted">
            Водитель нажал «Вывести на карту». Переведите сумму на его номер со счёта ИП и нажмите «Выплачено» —
            водителю придёт уведомление.
          </p>
          {data.withdrawalRequests.length === 0 ? (
            <p className="muted">Новых заявок нет.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Когда</th>
                  <th>Водитель</th>
                  <th>Телефон</th>
                  <th>Сумма</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.withdrawalRequests.map((request) => (
                  <tr key={request.id}>
                    <td>{dateTime(request.createdAt)}</td>
                    <td>{request.driver.fullName || '—'}</td>
                    <td>{request.driver.user.phone}</td>
                    <td><strong>{money(request.amount)}</strong></td>
                    <td>
                      <button className="button button-primary" onClick={() => void decide(request, 'paid')}>
                        Выплачено
                      </button>{' '}
                      <button className="button" onClick={() => void decide(request, 'reject')}>
                        Отклонить
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}

      <section className="card">
        <h2>Бонусы водителей: заработано, но ещё не выведено</h2>
        <p className="muted">
          Водители выводят сами, когда наберут минимум. Можно и заплатить раньше: переведите и нажмите «Выплачено».
        </p>
        {data.payoutsDue.length === 0 ? (
          <p className="muted">Сейчас никому не нужно платить.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Водитель</th>
                <th>Kaspi</th>
                <th>Бонусы</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.payoutsDue.map((row) => (
                <tr key={row.driverId}>
                  <td>{row.fullName || '—'}</td>
                  <td>{row.phone}</td>
                  <td><strong>{money(row.amount)}</strong></td>
                  <td>
                    <button className="button button-primary" onClick={() => void pay(row)}>
                      Выплачено
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>На проверке</h2>
        <p className="muted">
          Поездки с кэшбэком, которые не прошли проверку. Клиент уже заплатил водителю; вы решаете,
          начислять ли ему кэшбэк.
        </p>
        {data.review.length === 0 ? (
          <p className="muted">Подозрительных поездок нет.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Когда</th>
                <th>Маршрут</th>
                <th>Клиент</th>
                <th>Водитель</th>
                <th>Сумма</th>
                <th>Почему</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.review.map((ride) => (
                <tr key={ride.id}>
                  <td>{dateTime(ride.finishedAt)}</td>
                  <td>{ride.fromAddress} → {ride.toAddress}</td>
                  <td>{ride.passenger?.user.phone || '—'}</td>
                  <td>
                    {ride.driver?.fullName || '—'}
                    <br />
                    {ride.driver?.user.phone || ''}
                  </td>
                  <td>{money(ride.promoCashback)}</td>
                  <td>{ride.promoFlag}</td>
                  <td>
                    <button className="button button-primary" onClick={() => void review(ride.id, true)}>
                      Начислить
                    </button>{' '}
                    <button className="button" onClick={() => void review(ride.id, false)}>
                      Отказать
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.cashbackPaid.length > 0 ? (
        <section className="card">
          <h2>Кэшбэк выплачен</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Когда</th>
                <th>Клиент</th>
                <th>Kaspi</th>
                <th>Сумма</th>
              </tr>
            </thead>
            <tbody>
              {data.cashbackPaid.map((payout) => (
                <tr key={payout.id}>
                  <td>{dateTime(payout.paidAt ?? payout.createdAt)}</td>
                  <td>{payout.passenger.fullName || payout.passenger.user.phone}</td>
                  <td>{payout.kaspiPhone}</td>
                  <td>{money(payout.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {data.payouts.length > 0 ? (
        <section className="card">
          <h2>Бонусы водителям выплачены</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Когда</th>
                <th>Водитель</th>
                <th>Сумма</th>
              </tr>
            </thead>
            <tbody>
              {data.payouts.map((payout) => (
                <tr key={payout.id}>
                  <td>{dateTime(payout.createdAt)}</td>
                  <td>{payout.driver.fullName || payout.driver.user.phone}</td>
                  <td>{money(payout.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </>
  );
};
