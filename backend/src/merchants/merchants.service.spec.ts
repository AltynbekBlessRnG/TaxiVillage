import { MerchantsService } from './merchants.service';

describe('MerchantsService.listPublicMerchants', () => {
  const merchants = [
    { id: 'real', name: 'Real cafe', user: { phone: '+77010000000' } },
    { id: 'review', name: 'Review cafe', user: { phone: '+77000000003' } },
  ];
  const users: Record<string, string> = {
    reviewer: '+77000000001',
    person: '+77020000000',
  };
  const prisma = {
    merchant: { findMany: jest.fn().mockResolvedValue(merchants) },
    user: {
      findUnique: jest.fn(({ where }) => Promise.resolve({ phone: users[where.id] })),
    },
  };
  const config = {
    get: jest.fn().mockReturnValue('+77000000001, +77000000002, +77000000003'),
  };
  const service = new MerchantsService(prisma as any, config as any);

  it('hides the review cafe from guests', async () => {
    const list = await service.listPublicMerchants();
    expect(list.map((m: any) => m.id)).toEqual(['real']);
  });

  it('hides the review cafe from ordinary people', async () => {
    const list = await service.listPublicMerchants('person');
    expect(list.map((m: any) => m.id)).toEqual(['real']);
  });

  it('shows the review cafe to review accounts', async () => {
    const list = await service.listPublicMerchants('reviewer');
    expect(list.map((m: any) => m.id)).toEqual(['real', 'review']);
  });

  it('does not leak owner phones', async () => {
    const list = await service.listPublicMerchants('reviewer');
    expect(list.every((m: any) => m.user === undefined)).toBe(true);
  });
});
