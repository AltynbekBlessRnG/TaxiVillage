import {
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import {
  FoodOrderStatus,
  MerchantVerificationStatus,
  PaymentMethod,
  Prisma,
  UserRole,
} from '@prisma/client';
import { FoodOrdersService } from './food-orders.service';

function makeService(overrides: Record<string, any> = {}) {
  const prisma: any = {
    passengerProfile: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    merchant: { findUnique: jest.fn(), findMany: jest.fn() },
    foodOrder: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    foodOrderStatusHistory: { create: jest.fn() },
    promoCode: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    promoCodeRedemption: { count: jest.fn(), create: jest.fn() },
    merchantSettlement: { create: jest.fn() },
    $transaction: jest.fn(),
    ...overrides,
  };
  const gateway = {
    emitOrderCreated: jest.fn(),
    emitOrderUpdated: jest.fn(),
    emitDeliveryAvailable: jest.fn(),
  };
  const notifications = { sendPush: jest.fn() };
  return {
    prisma,
    gateway,
    notifications,
    service: new FoodOrdersService(
      prisma,
      gateway as any,
      notifications as any,
    ),
  };
}

describe('FoodOrdersService beta flow', () => {
  it('rejects card payments for food orders', async () => {
    const { service } = makeService();

    await expect(
      service.createOrderForPassenger('passenger-user', {
        merchantId: 'merchant',
        deliveryAddress: 'Ушарал',
        items: [{ menuItemId: 'item', qty: 1 }],
        paymentMethod: PaymentMethod.CARD,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns an existing order for the same idempotency key', async () => {
    const existing = { id: 'existing-order' };
    const { service, prisma } = makeService();
    prisma.foodOrder.findUnique.mockResolvedValue(existing);

    const result = await service.createOrderForPassenger(
      'passenger-user',
      {
        merchantId: 'merchant',
        deliveryAddress: 'Ушарал',
        items: [{ menuItemId: 'item', qty: 1 }],
        paymentMethod: PaymentMethod.CASH,
      },
      'same-request',
    );

    expect(result).toBe(existing);
    expect(prisma.passengerProfile.findUnique).not.toHaveBeenCalled();
  });

  it('calculates subtotal and delivery fee on the server', async () => {
    const { service, prisma, gateway } = makeService();
    const passenger = {
      id: 'passenger',
      userId: 'passenger-user',
      user: { phone: '+77010000000' },
    };
    const merchant = {
      id: 'merchant',
      userId: 'merchant-user',
      name: 'Донер',
      contactPhone: '+77020000000',
      whatsAppPhone: null,
      deliveryFee: new Prisma.Decimal(700),
      deliveryRadiusKm: 8,
      minOrder: new Prisma.Decimal(0),
      verificationStatus: MerchantVerificationStatus.VERIFIED,
      isOpen: true,
      openingHours: null,
      lat: null,
      lng: null,
      user: { phone: '+77020000000', pushToken: null },
      menuCategories: [
        {
          items: [
            {
              id: 'item',
              name: 'Донер',
              price: new Prisma.Decimal(1200),
              isAvailable: true,
            },
          ],
        },
      ],
    };
    prisma.passengerProfile.findUnique.mockResolvedValue(passenger);
    prisma.merchant.findUnique.mockResolvedValue(merchant);
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        foodOrder: {
          create: jest.fn().mockImplementation(({ data }) => {
            expect(Number(data.subtotal)).toBe(2400);
            expect(Number(data.deliveryFee)).toBe(700);
            expect(Number(data.driverPayout)).toBe(700);
            expect(Number(data.totalPrice)).toBe(3100);
            // No number given: the invoice goes to the customer's own phone.
            expect(data.kaspiPhone).toBe('+77010000000');
            return { id: 'order' };
          }),
        },
        promoCodeRedemption: { create: jest.fn() },
        promoCode: { update: jest.fn() },
      }),
    );
    prisma.foodOrder.findUnique.mockResolvedValue({
      id: 'order',
      passenger,
      merchant,
      driver: null,
      items: [],
      statusHistory: [],
    });

    const result = await service.createOrderForPassenger('passenger-user', {
      merchantId: 'merchant',
      deliveryAddress: 'Ушарал',
      items: [{ menuItemId: 'item', qty: 2 }],
      paymentMethod: PaymentMethod.KASPI_TRANSFER,
    });

    expect(result.id).toBe('order');
    expect(gateway.emitOrderCreated).toHaveBeenCalled();
  });

  it('allows only one driver to claim an available delivery', async () => {
    const { service, prisma } = makeService();
    prisma.driverProfile = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'driver',
        userId: 'driver-user',
        status: 'APPROVED',
        supportsTaxi: true,
        supportsCourier: false,
      }),
    };
    prisma.foodOrder.findFirst.mockResolvedValue(null);
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        foodOrder: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        foodOrderStatusHistory: { create: jest.fn() },
      }),
    );

    await expect(
      service.claimDelivery('driver-user', 'order'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('moves a prepared order to driver search and notifies available drivers', async () => {
    const { service, prisma, gateway } = makeService();
    prisma.merchant.findUnique.mockResolvedValue({
      id: 'merchant',
      userId: 'merchant-user',
    });
    prisma.foodOrder.findUnique
      .mockResolvedValueOnce({
        id: 'order',
        merchantId: 'merchant',
        status: FoodOrderStatus.PREPARING,
      })
      .mockResolvedValueOnce({
        id: 'order',
        status: FoodOrderStatus.SEARCHING_DRIVER,
        passenger: { userId: 'passenger-user', user: { pushToken: null } },
        merchant: { userId: 'merchant-user', name: 'Донер' },
        driver: null,
      });
    prisma.foodOrder.update.mockResolvedValue({});
    prisma.foodOrderStatusHistory.create.mockResolvedValue({});
    prisma.$transaction.mockImplementation(async (operations: Promise<any>[]) =>
      Promise.all(operations),
    );
    prisma.driverProfile = {
      findMany: jest.fn().mockResolvedValue([]),
    };

    await service.updateOrderStatusForMerchant(
      'merchant-user',
      'order',
      FoodOrderStatus.SEARCHING_DRIVER,
    );

    expect(gateway.emitDeliveryAvailable).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'order' }),
      [],
    );
    expect(gateway.emitOrderUpdated).toHaveBeenCalled();
  });

  it('does not expose an order to an unrelated passenger', async () => {
    const { service, prisma } = makeService();
    prisma.foodOrder.findUnique.mockResolvedValue({
      id: 'order',
      passenger: { userId: 'owner' },
      merchant: { userId: 'merchant' },
      driver: null,
    });

    await expect(
      service.getOrderByIdForUser('stranger', UserRole.PASSENGER, 'order'),
    ).rejects.toThrow('Food order not found');
  });

  describe("merchant's own courier", () => {
    function merchantOrder(overrides: Record<string, any> = {}) {
      return {
        id: 'order',
        merchantId: 'merchant',
        status: FoodOrderStatus.PREPARING,
        driverId: null,
        ownCourier: false,
        ...overrides,
      };
    }

    function shownOrder(overrides: Record<string, any> = {}) {
      return {
        id: 'order',
        passenger: { userId: 'passenger-user', user: { pushToken: 'passenger-token' } },
        merchant: { userId: 'merchant-user', name: 'Донер' },
        driver: null,
        ...overrides,
      };
    }

    it('hands a ready order to the own courier without searching for a driver', async () => {
      const { service, prisma, gateway, notifications } = makeService();
      prisma.merchant.findUnique.mockResolvedValue({ id: 'merchant', userId: 'merchant-user' });
      prisma.foodOrder.findUnique
        .mockResolvedValueOnce(merchantOrder())
        .mockResolvedValueOnce(
          shownOrder({ status: FoodOrderStatus.ON_DELIVERY, ownCourier: true }),
        );
      prisma.foodOrder.updateMany.mockResolvedValue({ count: 1 });
      prisma.foodOrderStatusHistory.create.mockResolvedValue({});

      await service.updateOrderStatusForMerchant(
        'merchant-user',
        'order',
        FoodOrderStatus.ON_DELIVERY,
      );

      expect(prisma.foodOrder.updateMany).toHaveBeenCalledWith({
        where: { id: 'order', status: FoodOrderStatus.PREPARING, driverId: null },
        data: expect.objectContaining({
          status: FoodOrderStatus.ON_DELIVERY,
          ownCourier: true,
          driverPayout: new Prisma.Decimal(0),
        }),
      });
      expect(gateway.emitDeliveryAvailable).not.toHaveBeenCalled();
      expect(notifications.sendPush).toHaveBeenCalledWith(
        'passenger-token',
        expect.objectContaining({ body: 'Курьер заведения везёт ваш заказ.' }),
      );
    });

    it('keeps an order a driver claimed a moment ago with that driver', async () => {
      const { service, prisma } = makeService();
      prisma.merchant.findUnique.mockResolvedValue({ id: 'merchant', userId: 'merchant-user' });
      prisma.foodOrder.findUnique.mockResolvedValueOnce(
        merchantOrder({ status: FoodOrderStatus.SEARCHING_DRIVER }),
      );
      prisma.foodOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.updateOrderStatusForMerchant('merchant-user', 'order', FoodOrderStatus.ON_DELIVERY),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it("does not let a merchant close an order one of our drivers carries", async () => {
      const { service, prisma } = makeService();
      prisma.merchant.findUnique.mockResolvedValue({ id: 'merchant', userId: 'merchant-user' });
      prisma.foodOrder.findUnique.mockResolvedValueOnce(
        merchantOrder({ status: FoodOrderStatus.ON_DELIVERY, driverId: 'driver' }),
      );

      await expect(
        service.updateOrderStatusForMerchant('merchant-user', 'order', FoodOrderStatus.DELIVERED),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets the customer close an order the own courier brought', async () => {
      const { service, prisma, gateway } = makeService();
      const onTheWay = shownOrder({ status: FoodOrderStatus.ON_DELIVERY, ownCourier: true });
      prisma.foodOrder.findUnique
        .mockResolvedValueOnce(onTheWay)
        .mockResolvedValueOnce({ ...onTheWay, status: FoodOrderStatus.DELIVERED });
      prisma.$transaction.mockResolvedValue(undefined);

      const result = await service.confirmReceived('passenger-user', 'order');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(result.status).toBe(FoodOrderStatus.DELIVERED);
      expect(gateway.emitOrderUpdated).toHaveBeenCalled();
    });

    it("does not let the customer close an order one of our drivers carries", async () => {
      const { service, prisma } = makeService();
      prisma.foodOrder.findUnique.mockResolvedValueOnce(
        shownOrder({ status: FoodOrderStatus.ON_DELIVERY, ownCourier: false }),
      );

      await expect(
        service.confirmReceived('passenger-user', 'order'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('closes forgotten own deliveries and skips one closed meanwhile', async () => {
      const { service, prisma, gateway, notifications } = makeService();
      prisma.foodOrder.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
      prisma.$transaction
        .mockRejectedValueOnce(new ConflictException())
        .mockResolvedValueOnce(undefined);
      prisma.foodOrder.findUniqueOrThrow.mockResolvedValue(
        shownOrder({ id: 'b', status: FoodOrderStatus.DELIVERED, ownCourier: true }),
      );

      await service.closeForgottenOwnDeliveries();

      expect(gateway.emitOrderUpdated).toHaveBeenCalledTimes(1);
      expect(notifications.sendPush).not.toHaveBeenCalled();
    });
  });
});
