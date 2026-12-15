import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UserRole } from '@prisma/client/index';
import { randomUUID } from 'crypto';

/** What a new driver starts with, so they can go online before their first top-up. */
const INITIAL_DRIVER_BALANCE = 1500;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async createUserWithProfile(params: {
    phone: string;
    email?: string;
    passwordHash: string;
    role: UserRole;
    fullName?: string;
    phoneVerifiedAt?: Date;
  }) {
    if (params.role === 'PASSENGER') {
      return this.prisma.user.create({
        data: {
          phone: params.phone,
          email: params.email,
          password: params.passwordHash,
          phoneVerifiedAt: params.phoneVerifiedAt,
          role: 'PASSENGER',
          passenger: {
            create: {
              fullName: params.fullName,
            },
          },
        },
      });
    }

    if (params.role === 'DRIVER') {
      return this.prisma.user.create({
        data: {
          phone: params.phone,
          email: params.email,
          password: params.passwordHash,
          phoneVerifiedAt: params.phoneVerifiedAt,
          role: 'DRIVER',
          driver: {
            create: {
              fullName: params.fullName,
              supportsTaxi: true,
              supportsCourier: true,
              supportsIntercity: false,
              driverMode: 'TAXI',
              courierTransportType: 'FOOT',
              status: 'APPROVED',
              balance: INITIAL_DRIVER_BALANCE,
            },
          },
        },
      });
    }

    if (params.role === 'COURIER') {
      return this.prisma.user.create({
        data: {
          phone: params.phone,
          email: params.email,
          password: params.passwordHash,
          phoneVerifiedAt: params.phoneVerifiedAt,
          role: 'COURIER',
          driver: {
            create: {
              fullName: params.fullName,
              supportsTaxi: false,
              supportsCourier: true,
              supportsIntercity: false,
              driverMode: 'COURIER',
              courierTransportType: 'FOOT',
              status: 'APPROVED',
              balance: INITIAL_DRIVER_BALANCE,
            },
          },
        },
      });
    }

    if (params.role === 'MERCHANT') {
      return this.prisma.user.create({
        data: {
          phone: params.phone,
          email: params.email,
          password: params.passwordHash,
          phoneVerifiedAt: params.phoneVerifiedAt,
          role: 'MERCHANT',
          merchant: {
            create: {
              name: params.fullName || 'Новое заведение',
            },
          },
        },
      });
    }

    if (params.role === 'DRIVER_INTERCITY') {
      return this.prisma.user.create({
        data: {
          phone: params.phone,
          email: params.email,
          password: params.passwordHash,
          phoneVerifiedAt: params.phoneVerifiedAt,
          role: 'DRIVER_INTERCITY',
          driver: {
            create: {
              fullName: params.fullName,
              supportsTaxi: false,
              supportsCourier: false,
              supportsIntercity: true,
              driverMode: 'INTERCITY',
              status: 'APPROVED',
              balance: INITIAL_DRIVER_BALANCE,
            },
          },
        },
      });
    }

    return this.prisma.user.create({
      data: {
        phone: params.phone,
        email: params.email,
        password: params.passwordHash,
        phoneVerifiedAt: params.phoneVerifiedAt,
        role: 'ADMIN',
      },
    });
  }
  async findOne(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        phone: true,
        email: true,
        avatarUrl: true,
        phoneVerifiedAt: true,
        isDeleted: true,
        deletedAt: true,
        role: true,
        createdAt: true,
        updatedAt: true,
        passenger: true,
        driver: {
          include: {
            car: true,
            documents: true,
          },
        },
        merchant: true,
      },
    });
  }

  findByPhone(phone: string) {
    return this.prisma.user.findFirst({
      where: { phone, isDeleted: false },
      include: {
        passenger: true,
        driver: true,
        merchant: true,
      },
    });
  }

  markPhoneVerified(userId: string, date = new Date()) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { phoneVerifiedAt: date },
    });
  }

  findAuthUserById(userId: string) {
    return (this.prisma.user as any).findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        refreshTokenHash: true,
        isDeleted: true,
      },
    }) as Promise<
      | {
          id: string;
          role: UserRole;
          refreshTokenHash: string | null;
          isDeleted: boolean;
        }
      | null
    >;
  }

  updateRefreshTokenHash(userId: string, refreshTokenHash: string | null) {
    return (this.prisma.user as any).update({
      where: { id: userId },
      data: { refreshTokenHash },
    });
  }

  async updatePushToken(userId: string, pushToken: string | null) {
    // A push token addresses a device, not an account. Signing a second
    // account in on the same phone used to leave the token on both rows, so
    // every push meant for the first one kept arriving on this device - and
    // the phone that account was actually being used on received nothing.
    if (pushToken) {
      await (this.prisma.user as any).updateMany({
        where: { pushToken, NOT: { id: userId } },
        data: { pushToken: null },
      });
    }

    return (this.prisma.user as any).update({
      where: { id: userId },
      data: { pushToken },
    });
  }

  updateAvatar(userId: string, avatarUrl: string | null) {
    return (this.prisma.user as any).update({
      where: { id: userId },
      data: { avatarUrl },
    });
  }

  async deleteCurrentUser(userId: string) {
    const tombstone = `deleted_${Date.now()}_${randomUUID().slice(0, 8)}`;

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: {
          passenger: true,
          driver: true,
          merchant: true,
        },
      });

      if (!user) {
        return { success: true };
      }

      if (user.passenger) {
        await tx.favoriteAddress.deleteMany({
          where: { passengerId: user.passenger.id },
        });

        await tx.passengerProfile.update({
          where: { id: user.passenger.id },
          data: { fullName: 'Удаленный аккаунт' },
        });
      }

      if (user.driver) {
        await tx.driverProfile.update({
          where: { id: user.driver.id },
          data: {
            fullName: 'Удаленный аккаунт',
            isOnline: false,
            lat: null,
            lng: null,
            supportsTaxi: false,
            supportsCourier: false,
            supportsIntercity: false,
          },
        });
      }

      if (user.merchant) {
        await tx.merchant.update({
          where: { id: user.merchant.id },
          data: {
            name: 'Удаленное заведение',
            whatsAppPhone: null,
            description: null,
            coverImageUrl: null,
            isOpen: false,
          },
        });
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          phone: tombstone,
          email: tombstone,
          password: tombstone,
          refreshTokenHash: null,
          pushToken: null,
          avatarUrl: null,
          isDeleted: true,
          deletedAt: new Date(),
        },
      });

      return { success: true };
    });
  }

  async upgradeLegacyIntercityDriver(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driver: { include: { car: true, documents: true } },
      },
    });

    if (!user || user.role !== 'DRIVER_INTERCITY') {
      return user;
    }

    return this.prisma.$transaction(async (tx) => {
      const baseDriver =
        user.driver ??
        (await tx.driverProfile.create({
          data: {
            userId: user.id,
            fullName: undefined,
            status: 'APPROVED',
            isOnline: false,
            rating: 5,
            balance: INITIAL_DRIVER_BALANCE,
            supportsTaxi: false,
            supportsCourier: false,
            supportsIntercity: true,
            driverMode: 'INTERCITY',
          },
        }));

      await tx.driverProfile.update({
        where: { id: baseDriver.id },
        data: {
          fullName: baseDriver.fullName ?? undefined,
          status: baseDriver.status,
          isOnline: baseDriver.isOnline,
          rating: baseDriver.rating,
          balance: Number(baseDriver.balance ?? 0) > 0 ? baseDriver.balance : INITIAL_DRIVER_BALANCE,
          supportsIntercity: true,
          supportsCourier: baseDriver.supportsCourier,
          supportsTaxi: baseDriver.supportsTaxi,
          driverMode: 'INTERCITY',
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          role: 'DRIVER',
        },
      });

      return tx.user.findUnique({
        where: { id: user.id },
        include: {
          passenger: true,
          driver: { include: { car: true, documents: true } },
          merchant: true,
        },
      });
    });
  }

  async upgradeLegacyCourier(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driver: true,
      },
    });

    if (!user || user.role !== 'COURIER') {
      return user;
    }

    return this.prisma.$transaction(async (tx) => {
      const baseDriver =
        user.driver ??
        (await tx.driverProfile.create({
          data: {
            userId: user.id,
            fullName: undefined,
            status: 'APPROVED',
            isOnline: false,
            rating: 5,
            balance: INITIAL_DRIVER_BALANCE,
            supportsTaxi: false,
            supportsCourier: true,
            supportsIntercity: false,
            driverMode: 'COURIER',
            courierTransportType: 'FOOT',
          },
        }));

      await tx.driverProfile.update({
        where: { id: baseDriver.id },
        data: {
          fullName: baseDriver.fullName ?? undefined,
          status: baseDriver.status,
          isOnline: baseDriver.isOnline,
          rating: baseDriver.rating,
          balance: Number(baseDriver.balance ?? 0) > 0 ? baseDriver.balance : INITIAL_DRIVER_BALANCE,
          supportsCourier: true,
          supportsTaxi: baseDriver.supportsTaxi,
          supportsIntercity: baseDriver.supportsIntercity,
          driverMode: 'COURIER',
          courierTransportType: baseDriver.courierTransportType ?? 'FOOT',
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          role: 'DRIVER',
        },
      });

      return tx.user.findUnique({
        where: { id: user.id },
        include: {
          passenger: true,
          driver: { include: { car: true, documents: true } },
          merchant: true,
        },
      });
    });
  }

  /**
   * Roles this account can already act as.
   *
   * `User.role` is only the role in use right now; what a person is actually
   * allowed to be is decided by the profiles they own, and those are separate
   * rows. So a passenger who signs up to drive keeps their passenger profile
   * and simply gains a second option here.
   */
  async getAvailableRoles(userId: string): Promise<UserRole[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { passenger: true, driver: true, merchant: true },
    });

    if (!user || user.isDeleted) {
      return [];
    }

    // An admin account is not a village role anyone switches in and out of.
    if (user.role === 'ADMIN') {
      return [UserRole.ADMIN];
    }

    const roles: UserRole[] = [];
    if (user.passenger) {
      roles.push(UserRole.PASSENGER);
    }
    if (user.driver) {
      roles.push(UserRole.DRIVER);
    }
    if (user.merchant) {
      roles.push(UserRole.MERCHANT);
    }
    return roles;
  }

  /** Gives an existing account a driver profile it did not have before. */
  async addDriverProfile(userId: string, fullName?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { driver: true, passenger: true, merchant: true },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Пользователь не найден');
    }
    if (user.role === 'ADMIN') {
      throw new BadRequestException('Администратор не может стать водителем');
    }
    if (user.driver) {
      return user.driver;
    }

    return this.prisma.driverProfile.create({
      data: {
        userId: user.id,
        // Reuse the name they already gave us, so nobody types it twice.
        fullName: fullName ?? user.passenger?.fullName ?? user.merchant?.name ?? undefined,
        status: 'APPROVED',
        isOnline: false,
        rating: 5,
        balance: INITIAL_DRIVER_BALANCE,
        supportsTaxi: true,
        supportsCourier: true,
        supportsIntercity: false,
        driverMode: 'TAXI',
        courierTransportType: 'FOOT',
      },
    });
  }

  /** Switches which of the account's profiles is the active one. */
  async setActiveRole(userId: string, role: UserRole) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { role },
    });
  }

  async ensureUnifiedDriverProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driver: true,
      },
    });

    if (!user || user.role !== 'DRIVER') {
      return user;
    }

    return this.prisma.$transaction(async (tx) => {
      const baseDriver =
        user.driver ??
        (await tx.driverProfile.create({
          data: {
            userId: user.id,
            fullName: undefined,
            status: 'APPROVED',
            isOnline: false,
            rating: 5,
            balance: INITIAL_DRIVER_BALANCE,
            supportsTaxi: true,
            supportsCourier: true,
            supportsIntercity: false,
            driverMode: 'TAXI',
            courierTransportType: 'FOOT',
          },
        }));

      await tx.driverProfile.update({
        where: { id: baseDriver.id },
        data: {
          supportsTaxi: baseDriver.supportsTaxi ?? true,
          supportsCourier: true,
          supportsIntercity: baseDriver.supportsIntercity ?? false,
          driverMode: baseDriver.driverMode ?? 'TAXI',
          courierTransportType: baseDriver.courierTransportType ?? 'FOOT',
          balance: Number(baseDriver.balance ?? 0) > 0 ? baseDriver.balance : INITIAL_DRIVER_BALANCE,
        },
      });

      return tx.user.findUnique({
        where: { id: user.id },
        include: {
          passenger: true,
          driver: { include: { car: true, documents: true } },
          merchant: true,
        },
      });
    });
  }
}

