import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { phonesMatch } from '../auth/telegram-phone.util';

@Injectable()
export class MerchantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private reviewPhones(): string[] {
    return String(this.config.get('APP_REVIEW_PHONES') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  /**
   * The store-review cafe exists only so app reviewers can try food
   * ordering. Real people never see it; review accounts do.
   */
  async listPublicMerchants(viewerUserId?: string) {
    const merchants = await this.prisma.merchant.findMany({
      where: { isOpen: true, verificationStatus: 'VERIFIED' },
      orderBy: [{ rating: 'desc' }, { name: 'asc' }],
      include: { user: { select: { phone: true } } },
    });
    const reviewPhones = this.reviewPhones();
    const isReviewPhone = (phone?: string | null) =>
      !!phone && reviewPhones.some((reviewPhone) => phonesMatch(reviewPhone, phone));

    let viewerIsReview = false;
    if (viewerUserId && reviewPhones.length > 0) {
      const viewer = await this.prisma.user.findUnique({
        where: { id: viewerUserId },
        select: { phone: true },
      });
      viewerIsReview = isReviewPhone(viewer?.phone);
    }

    return merchants
      .filter((merchant) => viewerIsReview || !isReviewPhone(merchant.user?.phone))
      .map((merchant) => {
        const { user, ...rest } = merchant;
        void user;
        return rest;
      });
  }

  async getMerchantMenu(merchantId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { id: merchantId },
      include: {
        menuCategories: {
          include: {
            items: {
              orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
      },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }
    return merchant;
  }

  async getProfile(userId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
      include: {
        user: true,
        menuCategories: {
          include: {
            items: {
              orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
      },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }
    return merchant;
  }

  async updateProfile(
    userId: string,
    data: {
      whatsAppPhone?: string;
      contactPhone?: string;
      name?: string;
      cuisine?: string;
      description?: string;
      address?: string;
      openingHours?: Record<string, unknown>;
      lat?: number;
      lng?: number;
      etaMinutes?: number;
      minOrder?: number;
      deliveryRadiusKm?: number;
      deliveryFee?: number;
      tone?: string;
      coverImageUrl?: string;
      isOpen?: boolean;
    },
  ) {
    const updateData: Prisma.MerchantUpdateInput = {
      whatsAppPhone: data.whatsAppPhone,
      contactPhone: data.contactPhone,
      name: data.name,
      cuisine: data.cuisine,
      description: data.description,
      address: data.address,
      openingHours: data.openingHours as Prisma.InputJsonValue | undefined,
      lat: data.lat,
      lng: data.lng,
      etaMinutes: data.etaMinutes,
      minOrder: data.minOrder,
      deliveryRadiusKm: data.deliveryRadiusKm,
      deliveryFee: data.deliveryFee,
      tone: data.tone,
      coverImageUrl: data.coverImageUrl,
      isOpen: data.isOpen,
    };

    return this.prisma.merchant.update({
      where: { userId },
      data: updateData,
    });
  }

  async createCategory(userId: string, data: { name: string }) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
      include: { menuCategories: true },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }
    return this.prisma.menuCategory.create({
      data: {
        merchantId: merchant.id,
        name: data.name,
        sortOrder: merchant.menuCategories.length,
      },
    });
  }

  async updateCategory(userId: string, categoryId: string, data: { name?: string }) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const category = await this.prisma.menuCategory.findUnique({
      where: { id: categoryId },
    });
    if (!category || category.merchantId !== merchant.id) {
      throw new NotFoundException('Category not found');
    }

    return this.prisma.menuCategory.update({
      where: { id: categoryId },
      data: {
        name: data.name,
      },
    });
  }

  async deleteCategory(userId: string, categoryId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const category = await this.prisma.menuCategory.findUnique({
      where: { id: categoryId },
      include: {
        items: true,
      },
    });
    if (!category || category.merchantId !== merchant.id) {
      throw new NotFoundException('Category not found');
    }

    if (category.items.length > 0) {
      throw new BadRequestException('Сначала удалите или перенесите блюда из этой категории');
    }

    await this.prisma.menuCategory.delete({
      where: { id: categoryId },
    });

    return { success: true };
  }

  async reorderCategory(userId: string, categoryId: string, direction: 'up' | 'down') {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const categories = await this.prisma.menuCategory.findMany({
      where: { merchantId: merchant.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const index = categories.findIndex((category) => category.id === categoryId);
    if (index === -1) {
      throw new NotFoundException('Category not found');
    }

    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= categories.length) {
      return { success: true };
    }

    const current = categories[index];
    const target = categories[swapIndex];

    await this.prisma.$transaction([
      this.prisma.menuCategory.update({
        where: { id: current.id },
        data: { sortOrder: target.sortOrder },
      }),
      this.prisma.menuCategory.update({
        where: { id: target.id },
        data: { sortOrder: current.sortOrder },
      }),
    ]);

    return { success: true };
  }

  async createMenuItem(
    userId: string,
    data: {
      categoryId: string;
      name: string;
      description?: string;
      price: number;
      imageUrl?: string;
    },
  ) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const category = await this.prisma.menuCategory.findUnique({
      where: { id: data.categoryId },
    });
    if (!category || category.merchantId !== merchant.id) {
      throw new NotFoundException('Category not found');
    }

    return this.prisma.menuItem.create({
      data: {
        categoryId: data.categoryId,
        sortOrder: (await this.prisma.menuItem.count({ where: { categoryId: data.categoryId } })),
        name: data.name,
        description: data.description || null,
        price: data.price,
        imageUrl: data.imageUrl || null,
      },
    });
  }

  async updateMenuItem(
    userId: string,
    itemId: string,
    data: {
      categoryId?: string;
      name?: string;
      description?: string;
      price?: number;
      imageUrl?: string;
    },
  ) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
      include: {
        category: true,
      },
    });
    if (!item || item.category.merchantId !== merchant.id) {
      throw new NotFoundException('Menu item not found');
    }

    if (data.categoryId && data.categoryId !== item.categoryId) {
      const category = await this.prisma.menuCategory.findUnique({
        where: { id: data.categoryId },
      });
      if (!category || category.merchantId !== merchant.id) {
        throw new NotFoundException('Category not found');
      }
    }

    return this.prisma.menuItem.update({
      where: { id: itemId },
      data: {
        categoryId: data.categoryId,
        name: data.name,
        description: data.description,
        price: data.price,
        imageUrl: data.imageUrl,
      },
    });
  }

  async deleteMenuItem(userId: string, itemId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
      include: {
        category: true,
      },
    });
    if (!item || item.category.merchantId !== merchant.id) {
      throw new NotFoundException('Menu item not found');
    }

    await this.prisma.menuItem.delete({
      where: { id: itemId },
    });

    return { success: true };
  }

  async reorderMenuItem(userId: string, itemId: string, direction: 'up' | 'down') {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }

    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
      include: {
        category: true,
      },
    });
    if (!item || item.category.merchantId !== merchant.id) {
      throw new NotFoundException('Menu item not found');
    }

    const items = await this.prisma.menuItem.findMany({
      where: { categoryId: item.categoryId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const index = items.findIndex((current) => current.id === itemId);
    if (index === -1) {
      throw new NotFoundException('Menu item not found');
    }

    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= items.length) {
      return { success: true };
    }

    const current = items[index];
    const target = items[swapIndex];

    await this.prisma.$transaction([
      this.prisma.menuItem.update({
        where: { id: current.id },
        data: { sortOrder: target.sortOrder },
      }),
      this.prisma.menuItem.update({
        where: { id: target.id },
        data: { sortOrder: current.sortOrder },
      }),
    ]);

    return { success: true };
  }

  async listMerchantOrders(userId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
    });
    if (!merchant) {
      throw new NotFoundException('Merchant not found');
    }
    return this.prisma.foodOrder.findMany({
      where: { merchantId: merchant.id },
      include: {
        items: true,
        passenger: {
          include: {
            user: true,
          },
        },
        driver: {
          include: {
            user: true,
            car: true,
          },
        },
        statusHistory: {
          orderBy: {
            createdAt: 'asc',
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
