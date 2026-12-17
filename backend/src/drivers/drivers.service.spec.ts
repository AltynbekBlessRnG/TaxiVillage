import { BadRequestException } from '@nestjs/common';
import { CourierTransportType, DocumentType, DriverMode, DriverStatus, RideStatus } from '@prisma/client';
import { DriversService } from './drivers.service';

describe('DriversService', () => {
  let prisma: any;
  let ridesGateway: { emitDriverMoved: jest.Mock };
  let redisService: any;
  let configService: any;
  let service: DriversService;

  beforeEach(() => {
    prisma = {
      driverProfile: {
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
      },
      ride: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
      },
      car: { update: jest.fn(), create: jest.fn() },
      driverDocument: { create: jest.fn() },
      courierOrder: { findMany: jest.fn() },
      $transaction: jest.fn(),
    };
    ridesGateway = { emitDriverMoved: jest.fn() };
    redisService = {
      onUserOffline: jest.fn(() => jest.fn()),
      isEnabled: jest.fn(() => true),
      clearCachedLocation: jest.fn(),
      getActiveAssignment: jest.fn(),
      clearActiveAssignment: jest.fn(),
      setActiveAssignment: jest.fn(),
      cacheLocation: jest.fn(),
      findNearbyUsers: jest.fn(),
      getCachedLocations: jest.fn(),
    };
    configService = {
      get: jest.fn(),
    };

    service = new DriversService(prisma, ridesGateway as any, redisService, configService);
  });

  it('rejects going online in courier car mode without car info', async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({
      userId: 'driver-user',
      status: DriverStatus.APPROVED,
      driverMode: DriverMode.COURIER,
      supportsCourier: true,
      courierTransportType: CourierTransportType.CAR,
      balance: 100,
      car: null,
      documents: [{ type: DocumentType.COURIER_ID, approved: true }],
    });

    await expect(service.setOnlineStatus('driver-user', true)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('uses redis assignment for current ride and avoids fallback query', async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 'driver-1' });
    redisService.getActiveAssignment.mockResolvedValue({
      entityId: 'ride-1',
      status: RideStatus.ON_THE_WAY,
      updatedAt: new Date().toISOString(),
    });
    prisma.ride.findUnique.mockResolvedValue({
      id: 'ride-1',
      driverId: 'driver-1',
      status: RideStatus.ON_THE_WAY,
    });

    const result = await service.getCurrentRideForDriver('driver-user');

    expect(result).toEqual({
      id: 'ride-1',
      driverId: 'driver-1',
      status: RideStatus.ON_THE_WAY,
    });
    expect(prisma.ride.findFirst).not.toHaveBeenCalled();
  });

  it('groups driver earnings on either side of midnight in Kazakhstan', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-16T20:00:00Z'));
    try {
      prisma.driverProfile.findUnique.mockResolvedValue({ id: 'driver-1', supportsCourier: true });
      prisma.ride.findMany.mockResolvedValue([
        { finishedAt: new Date('2026-12-16T18:59:59Z'), finalPrice: 400 },
        { finishedAt: new Date('2026-12-16T19:00:00Z'), finalPrice: 700 },
      ]);
      prisma.courierOrder.findMany.mockResolvedValue([
        { deliveredAt: new Date('2026-12-16T19:12:00Z'), estimatedPrice: 300 },
      ]);
      const metrics = await service.getMetrics('driver-user', 2);
      expect(metrics.todayEarnings).toBe(1000);
      expect(metrics.dailyBuckets).toMatchObject([
        { date: '2026-12-16', earnings: 400 },
        { date: '2026-12-17', earnings: 1000 },
      ]);
      expect(prisma.ride.findMany.mock.calls[0][0].where.finishedAt.gte)
        .toEqual(new Date('2026-12-15T19:00:00Z'));
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops sharing location immediately when an assignment ends', async () => {
    redisService.getActiveAssignment.mockResolvedValueOnce({ entityId: 'ride-1' }).mockResolvedValue(null);
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 'driver-1' });
    prisma.ride.findFirst.mockResolvedValue(null);
    await service.updateLocation('driver-user', 43.2, 76.9);
    await service.updateLocation('driver-user', 43.3, 76.9);
    expect(ridesGateway.emitDriverMoved).toHaveBeenCalledTimes(1);
  });

  it('caches location in redis and emits live movement for active ride', async () => {
    redisService.getActiveAssignment.mockResolvedValue({
      entityId: 'ride-1',
      status: RideStatus.ON_THE_WAY,
      updatedAt: new Date().toISOString(),
    });
    prisma.driverProfile.update.mockResolvedValue({});

    const result = await service.updateLocation('driver-user', 43.2, 76.9);

    expect(redisService.cacheLocation).toHaveBeenCalledWith('driver', 'driver-user', 43.2, 76.9);
    expect(prisma.driverProfile.update).toHaveBeenCalledWith({
      where: { userId: 'driver-user' },
      data: { lat: 43.2, lng: 76.9 },
    });
    expect(ridesGateway.emitDriverMoved).toHaveBeenCalledWith('ride-1', 43.2, 76.9);
    expect(result).toEqual({ success: true });
  });
});
