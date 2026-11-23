import { ConfigService } from '@nestjs/config';
import { HalykEpayClient } from './halyk-epay.client';

const token = { access_token: 'T', expires_in: '1200', scope: 'payment', token_type: 'Bearer' };

function client() {
  return new HalykEpayClient(new ConfigService({ HALYK_EPAY_MODE: 'test' }));
}

function mockHalyk(status: unknown) {
  const fetchMock = jest.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).includes('oauth2') ? token : status),
  }));
  (global as any).fetch = fetchMock;
  return fetchMock;
}

const p2p = (over: Record<string, unknown>) => ({
  result: { code: '100', message: 'SUCCESS' },
  transaction: {
    p2p: {
      invoiceID: '123456789012',
      amount: 3700,
      createdDate: '2026-11-23T15:05:00+05:00',
      statusName: 'CHARGE',
      reasonCode: '00',
      reason: 'Successfully completed',
      ...over,
    },
    receiver: { panMask: '440563...5096' },
  },
});

const expected = { amount: 3700, notBefore: new Date('2026-11-23T10:00:00Z') };

describe('HalykEpayClient.payoutStatus', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    (global as any).fetch = realFetch;
  });

  it('counts a charged transfer of this amount, made after we issued the number, as paid', async () => {
    mockHalyk(p2p({}));
    await expect(client().payoutStatus('123456789012', expected)).resolves.toEqual({
      state: 'PAID',
      cardMask: '440563...5096',
      reason: 'Successfully completed',
    });
  });

  it('never counts someone else\'s old transfer under the same number as ours', async () => {
    // What Halyk's shared test terminal really returned for 100000000001.
    mockHalyk(p2p({ amount: 100, createdDate: '2022-04-15T11:38:51+06:00' }));
    await expect(client().payoutStatus('100000000001', expected)).resolves.toEqual({ state: 'FOREIGN' });

    mockHalyk(p2p({ amount: 3700, createdDate: '2022-04-15T11:38:51+06:00' }));
    await expect(client().payoutStatus('100000000001', expected)).resolves.toEqual({ state: 'FOREIGN' });

    mockHalyk(p2p({ amount: 9999 }));
    await expect(client().payoutStatus('123456789012', expected)).resolves.toEqual({ state: 'FOREIGN' });
  });

  it('reads "invoice not found" as nothing happened yet', async () => {
    mockHalyk({ result: { code: '102', message: 'invoice not found' }, transaction: { p2p: { amount: 0 } } });
    await expect(client().payoutStatus('123456789012', expected)).resolves.toEqual({ state: 'NOT_FOUND' });
  });

  it('reads a blocked card as failed and an unfinished one as pending', async () => {
    mockHalyk(p2p({ statusName: 'REJECT', reasonCode: '489', reason: 'Restricted card' }));
    await expect(client().payoutStatus('123456789012', expected)).resolves.toEqual({
      state: 'FAILED',
      reason: 'Restricted card',
    });

    mockHalyk(p2p({ statusName: 'AUTH', reasonCode: '454', reason: 'Операция не удалась' }));
    await expect(client().payoutStatus('123456789012', expected)).resolves.toMatchObject({ state: 'PENDING' });
  });

  it('is off unless a mode is set, and prod needs real credentials', () => {
    expect(new HalykEpayClient(new ConfigService({})).enabled).toBe(false);
    expect(new HalykEpayClient(new ConfigService({ HALYK_EPAY_MODE: 'prod' })).enabled).toBe(false);
    expect(
      new HalykEpayClient(
        new ConfigService({
          HALYK_EPAY_MODE: 'prod',
          HALYK_EPAY_CLIENT_ID: 'id',
          HALYK_EPAY_CLIENT_SECRET: 'secret',
          HALYK_EPAY_OCT_TERMINAL: 'terminal',
        }),
      ).mode,
    ).toBe('prod');
  });
});
