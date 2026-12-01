import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { PhoneOtpPurpose, Prisma, UserRole } from '@prisma/client/index';
import { randomInt, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { TelegramOtpService } from './telegram-otp.service';
import { SmsService } from './sms.service';
import type { Lang } from '../i18n/translate';
import { phonesMatch } from './telegram-phone.util';

type PublicRegisterRole = 'PASSENGER' | 'DRIVER' | 'MERCHANT';

export interface JwtPayload {
  sub: string;
  role: UserRole;
  tokenType: 'access' | 'refresh';
}

type VerificationSessionResponse = {
  sessionId: string;
  expiresAt: string;
  telegramBotUrl: string | null;
  resendAfterSeconds: number;
  /** The code went out by SMS: the app asks for it instead of Telegram. */
  sms?: boolean;
  debugCode?: string;
};

type VerificationStatusResponse = {
  verified: boolean;
  verificationToken: string | null;
  expiresAt: string;
};

@Injectable()
export class AuthService {
  private readonly otpTtlMinutes: number;
  private readonly otpResendSeconds: number;
  private readonly maxAttempts = 5;
  private readonly rateLimitBuckets = new Map<string, number[]>();

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly telegramOtpService: TelegramOtpService,
    private readonly smsService: SmsService,
  ) {
    this.otpTtlMinutes = Number(this.configService.get('OTP_TTL_MINUTES') || 10);
    this.otpResendSeconds = Number(this.configService.get('OTP_RESEND_SECONDS') || 45);
  }

  async register(input: {
    phone: string;
    email?: string;
    password: string;
    role: PublicRegisterRole;
    fullName?: string;
  }) {
    return this.startRegisterVerification(input);
  }

  async login(phone: string, password: string) {
    let user = await this.usersService.findByPhone(phone);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.role === 'ADMIN') {
      const tokens = await this.issueTokens(user.id, user.role);
      return { user: this.toSafeUser(user), ...tokens };
    }

    throw new BadRequestException('Используйте подтверждение номера через Telegram.');
  }

  async startRegisterVerification(input: {
    phone: string;
    email?: string;
    password: string;
    role: PublicRegisterRole;
    fullName?: string;
  }) {
    const existingUser = await this.usersService.findByPhone(input.phone);
    if (existingUser) {
      throw new BadRequestException(
        'Пользователь с таким номером телефона уже существует. Попробуйте войти.',
      );
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const session = await this.createOtpSession({
      phone: input.phone,
      purpose: PhoneOtpPurpose.REGISTER,
      payload: {
        phone: input.phone,
        email: input.email,
        passwordHash,
        role: input.role,
        fullName: input.fullName,
      },
    });

    return this.buildSessionResponse(session);
  }

  async startLoginVerification(input: { phone: string; password: string }) {
    let user = await this.usersService.findByPhone(input.phone);
    if (!user) {
      throw new UnauthorizedException('Неверный телефон или пароль');
    }

    const valid = await bcrypt.compare(input.password, user.password);
    if (!valid) {
      throw new UnauthorizedException('Неверный телефон или пароль');
    }

    user = await this.normalizeLegacyUser(user.id, user.role);
    if (!user) {
      throw new UnauthorizedException('Неверный телефон или пароль');
    }

    const session = await this.createOtpSession({
      phone: input.phone,
      purpose: PhoneOtpPurpose.LOGIN,
      payload: {
        userId: user.id,
        role: user.role,
      },
    });

    return this.buildSessionResponse(session);
  }

  /**
   * Phone-only sign-in: the number confirmed in Telegram is the whole proof of
   * identity, so there is no password to invent or forget. A known number
   * starts a login; an unknown one needs a name first, then starts a sign-up.
   * The two existing complete endpoints finish either session.
   */
  async startPhoneVerification(
    input: {
      phone: string;
      fullName?: string;
      role?: PublicRegisterRole;
    },
    lang: Lang = 'ru',
  ): Promise<
    | { needsName: true }
    | (VerificationSessionResponse & { flow: 'LOGIN' | 'REGISTER' })
  > {
    const existing = await this.usersService.findByPhone(input.phone);
    if (existing && !existing.isDeleted) {
      // Admin and the store-review accounts sign in with a password elsewhere.
      if (existing.role === UserRole.ADMIN) {
        throw new BadRequestException('Этот номер входит через панель администратора.');
      }
      const user = await this.normalizeLegacyUser(existing.id, existing.role);
      if (!user) {
        throw new UnauthorizedException('Пользователь не найден');
      }
      await this.assertSmsPausePassed(input.phone);
      const session = await this.createOtpSession({
        phone: input.phone,
        purpose: PhoneOtpPurpose.LOGIN,
        payload: { userId: user.id, role: user.role },
      });
      const sms = await this.sendSmsCode(session, lang);
      return { ...this.buildSessionResponse(session), sms, flow: 'LOGIN' };
    }

    const fullName = input.fullName?.trim();
    if (!fullName) {
      return { needsName: true };
    }

    await this.assertSmsPausePassed(input.phone);
    // The column is required, but nobody signs in with it: an unguessable
    // hash keeps the old password endpoints from ever matching.
    const passwordHash = await bcrypt.hash(randomUUID(), 10);
    const session = await this.createOtpSession({
      phone: input.phone,
      purpose: PhoneOtpPurpose.REGISTER,
      payload: {
        phone: input.phone,
        passwordHash,
        role: input.role ?? UserRole.PASSENGER,
        fullName,
      },
    });
    const sms = await this.sendSmsCode(session, lang);
    return { ...this.buildSessionResponse(session), sms, flow: 'REGISTER' };
  }

  async reviewLogin(phone: string, password: string) {
    const enabled = this.configService.get('APP_REVIEW_LOGIN_ENABLED') === 'true';
    const allowedPhones = String(this.configService.get('APP_REVIEW_PHONES') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    if (!enabled || !allowedPhones.some((allowedPhone) => phonesMatch(allowedPhone, phone))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    let user = await this.usersService.findByPhone(phone);
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    user = await this.normalizeLegacyUser(user.id, user.role);
    if (!user || user.isDeleted) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.issueTokens(user.id, user.role);
    return { user: this.toSafeUser(user), ...tokens };
  }

  async resendCode(sessionId: string, lang: Lang = 'ru') {
    const session = await this.prisma.phoneOtpSession.findUnique({
      where: { id: sessionId },
    });

    if (!session || session.usedAt) {
      throw new BadRequestException('Сессия подтверждения не найдена');
    }

    if (
      session.telegramDeliveredAt &&
      Date.now() - session.telegramDeliveredAt.getTime() < this.otpResendSeconds * 1000
    ) {
      throw new BadRequestException(
        `Подождите ${this.otpResendSeconds} сек. перед повторной отправкой кода.`,
      );
    }

    await this.assertSmsPausePassed(session.phone);

    const refreshed = await this.rotateSessionCode(session.id);
    const sms = await this.sendSmsCode(refreshed, lang);
    if (refreshed.telegramChatId) {
      const delivered = await this.telegramOtpService.requestPhoneContact(
        refreshed.telegramChatId,
        refreshed.phone,
      );
      if (delivered) {
        await this.prisma.phoneOtpSession.update({
          where: { id: refreshed.id },
          data: { telegramDeliveredAt: new Date() },
        });
      }
    }

    return { ...this.buildSessionResponse(refreshed), sms };
  }

  /** True when the code went out by SMS; false sends the person to Telegram. */
  /**
   * Checked before a code changes or a new session replaces the old one:
   * otherwise the code already sent by SMS stops working while the pause
   * keeps a new one from going out, and the person is left with none.
   */
  private async assertSmsPausePassed(phone: string) {
    const wait = await this.smsService.secondsUntilNext(phone);
    if (wait > 0) {
      throw new BadRequestException(`Подождите ${wait} сек. перед повторной отправкой кода.`);
    }
  }

  private async sendSmsCode(session: { id: string; phone: string; code: string }, lang: Lang) {
    if (!this.smsService.enabled) return false;
    const result = await this.smsService.sendCode({
      phone: session.phone,
      code: session.code,
      sessionId: session.id,
      lang,
    });
    return result.sent;
  }

  async getVerificationStatus(sessionId: string): Promise<VerificationStatusResponse> {
    const session = await this.prisma.phoneOtpSession.findUnique({
      where: { id: sessionId },
    });

    if (!session || session.usedAt) {
      throw new BadRequestException('Сессия подтверждения не найдена');
    }

    return {
      verified: Boolean(session.verifiedAt && session.verificationToken),
      verificationToken: session.verificationToken ?? null,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async verifyCode(sessionId: string, code: string) {
    const session = await this.prisma.phoneOtpSession.findUnique({
      where: { id: sessionId },
    });

    if (!session || session.usedAt) {
      throw new BadRequestException('Сессия подтверждения не найдена');
    }

    if (session.verifiedAt) {
      return {
        verificationToken: session.verificationToken,
      };
    }

    if (session.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Код истек. Отправьте новый код.');
    }

    if (session.attempts >= this.maxAttempts) {
      throw new BadRequestException('Превышено количество попыток. Запросите новый код.');
    }

    if (session.code !== code.trim()) {
      await this.prisma.phoneOtpSession.update({
        where: { id: session.id },
        data: {
          attempts: { increment: 1 },
        },
      });
      throw new BadRequestException('Неверный код подтверждения');
    }

    const verificationToken = randomUUID();
    await this.prisma.phoneOtpSession.update({
      where: { id: session.id },
      data: {
        verifiedAt: new Date(),
        verificationToken,
        attempts: { increment: 1 },
      },
    });

    return { verificationToken };
  }

  async completeRegister(verificationToken: string) {
    const session = await this.prisma.phoneOtpSession.findUnique({
      where: { verificationToken },
    });

    if (!session || session.usedAt || !session.verifiedAt || session.purpose !== PhoneOtpPurpose.REGISTER) {
      throw new BadRequestException('Подтверждение не найдено или уже использовано');
    }

    const payload = (session.payload || {}) as Prisma.JsonObject;
    const user = await this.usersService.createUserWithProfile({
      phone: String(payload.phone || session.phone),
      email: payload.email ? String(payload.email) : undefined,
      passwordHash: String(payload.passwordHash || ''),
      role: String(payload.role || 'PASSENGER') as UserRole,
      fullName: payload.fullName ? String(payload.fullName) : undefined,
      phoneVerifiedAt: new Date(),
    });

    await this.prisma.phoneOtpSession.update({
      where: { id: session.id },
      data: { usedAt: new Date() },
    });

    const tokens = await this.issueTokens(user.id, user.role);
    return { user: this.toSafeUser(user), ...tokens };
  }

  async completeLogin(verificationToken: string) {
    const session = await this.prisma.phoneOtpSession.findUnique({
      where: { verificationToken },
    });

    if (!session || session.usedAt || !session.verifiedAt || session.purpose !== PhoneOtpPurpose.LOGIN) {
      throw new BadRequestException('Подтверждение не найдено или уже использовано');
    }

    const payload = (session.payload || {}) as Prisma.JsonObject;
    const payloadUserId = payload.userId ? String(payload.userId) : '';
    let user = payloadUserId ? await this.usersService.findOne(payloadUserId) : null;

    if (!user) {
      const fallbackUser = await this.usersService.findByPhone(session.phone);
      if (!fallbackUser) {
        throw new UnauthorizedException('Пользователь не найден');
      }
      user = await this.usersService.findOne(fallbackUser.id);
    }

    if (!user) {
      throw new UnauthorizedException('Пользователь не найден');
    }

    const normalizedUser = await this.normalizeLegacyUser(user.id, user.role);
    if (!normalizedUser) {
      throw new UnauthorizedException('Пользователь не найден');
    }

    await this.usersService.markPhoneVerified(normalizedUser.id);
    await this.prisma.phoneOtpSession.update({
      where: { id: session.id },
      data: { usedAt: new Date() },
    });

    const tokens = await this.issueTokens(normalizedUser.id, normalizedUser.role);
    return { user: this.toSafeUser(normalizedUser), ...tokens };
  }

  async handleTelegramWebhook(update: any) {
    const messageText = update?.message?.text?.trim();
    const chatId = update?.message?.chat?.id?.toString();
    const contact = update?.message?.contact;
    const fromUserId = update?.message?.from?.id;

    if (!chatId) {
      return { ok: true };
    }

    if (messageText?.startsWith('/start otp_')) {
      const sessionId = messageText.replace('/start otp_', '').trim();
      const session = await this.prisma.phoneOtpSession.findUnique({
        where: { id: sessionId },
      });

      if (!session || session.usedAt) {
        await this.telegramOtpService.sendText(
          chatId,
          'Сессия подтверждения не найдена или уже закрыта. Вернитесь в приложение и запросите новый код.',
        );
        return { ok: true };
      }

      const refreshed = await this.rotateSessionCode(session.id, { telegramChatId: chatId });
      const delivered = await this.telegramOtpService.requestPhoneContact(chatId, refreshed.phone);

      if (delivered) {
        await this.prisma.phoneOtpSession.update({
          where: { id: refreshed.id },
          data: { telegramDeliveredAt: new Date(), telegramChatId: chatId },
        });
      }

      return { ok: true };
    }

    if (contact) {
      const session = await this.prisma.phoneOtpSession.findFirst({
        where: {
          telegramChatId: chatId,
          usedAt: null,
        },
        orderBy: {
          updatedAt: 'desc',
        },
      });

      if (!session) {
        await this.telegramOtpService.sendText(
          chatId,
          'Активная сессия подтверждения не найдена. Вернитесь в приложение и начните вход заново.',
        );
        return { ok: true };
      }

      // Only the "share my number" button proves the number is the sender's:
      // it always carries the sender's own user_id. A card picked from the
      // phone book can hold any number and often has no user_id at all, and
      // with phone-only login that would let anyone into anyone's account.
      if (!contact.user_id || !fromUserId || Number(contact.user_id) !== Number(fromUserId)) {
        await this.telegramOtpService.sendText(
          chatId,
          'Нужно отправить именно свой номер через кнопку Telegram, а не чужой контакт.',
        );
        return { ok: true };
      }

      if (!phonesMatch(session.phone, contact.phone_number || '')) {
        await this.telegramOtpService.sendText(
          chatId,
          `Номер из Telegram не совпал с номером из приложения.\n` +
            `В приложении: ${session.phone}\n` +
            `Отправьте тот же номер или начните заново.`,
        );
        return { ok: true };
      }

      const verificationToken = session.verificationToken || randomUUID();
      await this.prisma.phoneOtpSession.update({
        where: { id: session.id },
        data: {
          verifiedAt: new Date(),
          verificationToken,
          telegramChatId: chatId,
          telegramDeliveredAt: new Date(),
        },
      });

      await this.telegramOtpService.sendText(
        chatId,
        'Номер подтверждён. Вернитесь в Zhetysu Go — вход завершится сам.',
      );

      return { ok: true };
    }

    return { ok: true };
  }

  validateTelegramWebhookSecret(secretToken?: string) {
    const expectedSecret = this.configService.get<string>('TELEGRAM_WEBHOOK_SECRET')?.trim();
    if (!expectedSecret) {
      throw new UnauthorizedException('Webhook secret is not configured');
    }
    if (!secretToken || secretToken !== expectedSecret) {
      throw new UnauthorizedException('Invalid webhook secret');
    }
  }

  enforceRateLimit(params: {
    bucket: string;
    key: string;
    limit: number;
    windowMs: number;
  }) {
    const bucketKey = `${params.bucket}:${params.key}`;
    const now = Date.now();
    const windowStart = now - params.windowMs;
    const existing = this.rateLimitBuckets.get(bucketKey) ?? [];
    const recent = existing.filter((value) => value > windowStart);

    if (recent.length >= params.limit) {
      throw new HttpException('Too many requests. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }

    recent.push(now);
    this.rateLimitBuckets.set(bucketKey, recent);
  }

  async refresh(refreshToken: string) {
    try {
      const payload = this.jwtService.verify<JwtPayload>(refreshToken);
      if (payload.tokenType !== 'refresh') {
        throw new UnauthorizedException('Invalid refresh token');
      }

      const user = await this.usersService.findAuthUserById(payload.sub);
      if (!user?.refreshTokenHash || user.isDeleted) {
        throw new UnauthorizedException('Refresh token revoked');
      }

      const valid = await bcrypt.compare(refreshToken, user.refreshTokenHash);
      if (!valid) {
        throw new UnauthorizedException('Refresh token revoked');
      }

      const refreshedUser = await this.usersService.findOne(payload.sub);
      if (!refreshedUser) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      const normalizedUser = await this.normalizeLegacyUser(refreshedUser.id, refreshedUser.role);
      return this.issueTokens(payload.sub, (normalizedUser?.role ?? refreshedUser.role) as UserRole);
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  /** What this account can be, and what it is right now. */
  async getRoles(userId: string) {
    const user = await this.usersService.findOne(userId);
    if (!user) {
      throw new UnauthorizedException('Пользователь не найден');
    }

    return {
      activeRole: user.role,
      availableRoles: await this.usersService.getAvailableRoles(userId),
    };
  }

  /**
   * Signs an existing account up to drive. Their old profile is left alone -
   * a driver who also orders taxis is the normal case in a village, not an
   * edge case, and making them register a second phone number to do it was
   * the reason nobody could.
   */
  async becomeDriver(userId: string, fullName?: string) {
    await this.usersService.addDriverProfile(userId, fullName);
    return this.switchRole(userId, UserRole.DRIVER);
  }

  async switchRole(userId: string, role: UserRole) {
    const availableRoles = await this.usersService.getAvailableRoles(userId);
    if (!availableRoles.includes(role)) {
      throw new BadRequestException('У аккаунта нет такой роли');
    }

    await this.usersService.setActiveRole(userId, role);

    // The role travels inside the JWT and every guard reads it from there, so
    // the switch only takes effect once the app is holding new tokens.
    const tokens = await this.issueTokens(userId, role);
    return { ...tokens, role, availableRoles };
  }

  async revokeRefreshToken(userId: string) {
    await this.usersService.updateRefreshTokenHash(userId, null);
    // The push token is deliberately left in place. updatePushToken() already
    // takes the device away from whoever held it before, so clearing it here
    // bought nothing - and it silently killed notifications for every person
    // the refresh path signed out by mistake, until they logged in again.
  }

  private async createOtpSession(params: {
    phone: string;
    purpose: PhoneOtpPurpose;
    payload: Prisma.JsonObject;
  }) {
    await this.prisma.phoneOtpSession.updateMany({
      where: {
        phone: params.phone,
        purpose: params.purpose,
        usedAt: null,
        verifiedAt: null,
      },
      data: {
        usedAt: new Date(),
      },
    });

    const code = this.generateCode();
    return this.prisma.phoneOtpSession.create({
      data: {
        phone: params.phone,
        purpose: params.purpose,
        code,
        expiresAt: this.buildExpiryDate(),
        payload: params.payload,
      },
    });
  }

  private buildSessionResponse(session: {
    id: string;
    code: string;
    expiresAt: Date;
  }): VerificationSessionResponse {
    const response: VerificationSessionResponse = {
      sessionId: session.id,
      expiresAt: session.expiresAt.toISOString(),
      telegramBotUrl: this.telegramOtpService.buildStartUrl(session.id),
      resendAfterSeconds: this.otpResendSeconds,
    };

    if (this.configService.get('NODE_ENV') !== 'production') {
      response.debugCode = session.code;
    }

    return response;
  }

  private async rotateSessionCode(sessionId: string, extraData?: Partial<{
    telegramChatId: string;
  }>) {
    return this.prisma.phoneOtpSession.update({
      where: { id: sessionId },
      data: {
        code: this.generateCode(),
        expiresAt: this.buildExpiryDate(),
        attempts: 0,
        verificationToken: null,
        verifiedAt: null,
        ...(extraData?.telegramChatId ? { telegramChatId: extraData.telegramChatId } : {}),
      },
    });
  }

  private buildExpiryDate() {
    return new Date(Date.now() + this.otpTtlMinutes * 60 * 1000);
  }

  private generateCode() {
    return randomInt(100000, 999999).toString();
  }

  private async normalizeLegacyUser(userId: string, role: UserRole) {
    if (role === 'DRIVER_INTERCITY') {
      return this.usersService.upgradeLegacyIntercityDriver(userId);
    }

    if (role === 'COURIER') {
      return this.usersService.upgradeLegacyCourier(userId);
    }

    if (role === 'DRIVER') {
      return this.usersService.ensureUnifiedDriverProfile(userId);
    }

    return this.usersService.findByPhone(
      (await this.usersService.findOne(userId))?.phone || '',
    ) as any;
  }

  private async issueTokens(userId: string, role: UserRole) {
    const accessToken = this.jwtService.sign(
      { sub: userId, role, tokenType: 'access' } satisfies JwtPayload,
      {
        expiresIn: '15m',
      },
    );
    const refreshToken = this.jwtService.sign(
      { sub: userId, role, tokenType: 'refresh' } satisfies JwtPayload,
      {
        // Rotated on every refresh, revoked on logout. Seven days signed out
        // anyone who rides less than weekly, and each return cost them a
        // Telegram round-trip; a village passenger may go a month between rides.
        expiresIn: '90d',
      },
    );
    const refreshTokenHash = await bcrypt.hash(refreshToken, 10);
    await this.usersService.updateRefreshTokenHash(userId, refreshTokenHash);

    return { accessToken, refreshToken };
  }

  private toSafeUser(user: any) {
    const safeUser = { ...user };
    delete safeUser.password;
    delete safeUser.refreshTokenHash;
    return safeUser;
  }
}
