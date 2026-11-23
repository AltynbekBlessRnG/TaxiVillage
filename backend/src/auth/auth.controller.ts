import { parseLang } from '../i18n/translate';
import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsPhoneNumber,
  IsString,
  MinLength,
} from 'class-validator';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client/index';
import { AuthService } from './auth.service';

type PublicRegisterRole = 'PASSENGER' | 'DRIVER' | 'MERCHANT';

// These messages are shown to the user as-is by the app, so they are in Russian.
const PHONE_MESSAGE = 'Введите номер в формате +7 700 000 00 00';
const PASSWORD_MESSAGE = 'Пароль должен содержать минимум 6 символов';

class RegisterDto {
  @IsPhoneNumber(undefined, { message: PHONE_MESSAGE })
  phone!: string;

  @IsOptional()
  @IsEmail({}, { message: 'Введите корректный email' })
  email?: string;

  @IsString({ message: PASSWORD_MESSAGE })
  @MinLength(6, { message: PASSWORD_MESSAGE })
  password!: string;

  @IsIn([UserRole.PASSENGER, UserRole.DRIVER, UserRole.MERCHANT], {
    message: 'Выберите роль',
  })
  role!: PublicRegisterRole;

  @IsOptional()
  @IsString()
  fullName?: string;
}

class BecomeDriverDto {
  @IsOptional()
  @IsString()
  fullName?: string;
}

class SwitchRoleDto {
  @IsIn([UserRole.PASSENGER, UserRole.DRIVER, UserRole.MERCHANT], {
    message: 'Выберите роль',
  })
  role!: PublicRegisterRole;
}

class LoginDto {
  @IsPhoneNumber(undefined, { message: PHONE_MESSAGE })
  phone!: string;

  @IsString({ message: 'Введите пароль' })
  password!: string;
}

class PhoneStartDto {
  @IsPhoneNumber(undefined, { message: PHONE_MESSAGE })
  phone!: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsIn([UserRole.PASSENGER, UserRole.DRIVER, UserRole.MERCHANT], {
    message: 'Выберите роль',
  })
  role?: PublicRegisterRole;
}

class RefreshDto {
  @IsString()
  refreshToken!: string;
}

class VerifyCodeDto {
  @IsString()
  sessionId!: string;

  @IsString()
  @MinLength(4)
  code!: string;
}

class CompleteVerificationDto {
  @IsString()
  verificationToken!: string;
}

class ResendCodeDto {
  @IsString()
  sessionId!: string;
}

class VerificationStatusDto {
  @IsString()
  sessionId!: string;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private resolveClientKey(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      return forwarded.split(',')[0]?.trim() || req.ip || 'unknown';
    }
    return req.ip || 'unknown';
  }

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('register/start')
  startRegister(@Req() req: Request, @Body() dto: RegisterDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-register-start',
      key: this.resolveClientKey(req),
      limit: 5,
      windowMs: 60_000,
    });
    return this.authService.startRegisterVerification(dto);
  }

  @Post('register/complete')
  completeRegister(@Body() dto: CompleteVerificationDto) {
    return this.authService.completeRegister(dto.verificationToken);
  }

  @Post('login')
  login(@Req() req: Request, @Body() dto: LoginDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-login',
      key: this.resolveClientKey(req),
      limit: 10,
      windowMs: 60_000,
    });
    return this.authService.login(dto.phone, dto.password);
  }

  @Post('login/start')
  startLogin(@Req() req: Request, @Body() dto: LoginDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-login-start',
      key: this.resolveClientKey(req),
      limit: 6,
      windowMs: 60_000,
    });
    return this.authService.startLoginVerification(dto);
  }

  @Post('phone/start')
  startPhone(@Req() req: Request, @Body() dto: PhoneStartDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-phone-start',
      key: this.resolveClientKey(req),
      limit: 8,
      windowMs: 60_000,
    });
    return this.authService.startPhoneVerification(dto, parseLang(req.headers['x-lang']));
  }

  @Post('review-login')
  reviewLogin(@Req() req: Request, @Body() dto: LoginDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-review-login',
      key: this.resolveClientKey(req),
      limit: 10,
      windowMs: 60_000,
    });
    return this.authService.reviewLogin(dto.phone, dto.password);
  }

  @Post('login/complete')
  completeLogin(@Body() dto: CompleteVerificationDto) {
    return this.authService.completeLogin(dto.verificationToken);
  }

  @Post('verify-code')
  verifyCode(@Req() req: Request, @Body() dto: VerifyCodeDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-verify-code',
      key: this.resolveClientKey(req),
      limit: 10,
      windowMs: 60_000,
    });
    return this.authService.verifyCode(dto.sessionId, dto.code);
  }

  @Post('otp/resend')
  resendCode(@Req() req: Request, @Body() dto: ResendCodeDto) {
    this.authService.enforceRateLimit({
      bucket: 'auth-otp-resend',
      key: this.resolveClientKey(req),
      limit: 5,
      windowMs: 60_000,
    });
    return this.authService.resendCode(dto.sessionId, parseLang(req.headers['x-lang']));
  }

  @Post('verification-status')
  verificationStatus(@Body() dto: VerificationStatusDto) {
    return this.authService.getVerificationStatus(dto.sessionId);
  }

  @Post('telegram/webhook')
  telegramWebhook(
    @Req() req: Request,
    @Body() update: any,
  ) {
    this.authService.validateTelegramWebhookSecret(
      req.header('x-telegram-bot-api-secret-token') || undefined,
    );
    return this.authService.handleTelegramWebhook(update);
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.authService.refresh(dto.refreshToken);
  }

  @Post('logout')
  @UseGuards(AuthGuard('jwt'))
  async logout(@Req() req: any) {
    await this.authService.revokeRefreshToken(req.user.userId);
    return { success: true };
  }

  @Get('roles')
  @UseGuards(AuthGuard('jwt'))
  getRoles(@Req() req: any) {
    return this.authService.getRoles(req.user.userId);
  }

  @Post('roles/driver')
  @UseGuards(AuthGuard('jwt'))
  becomeDriver(@Req() req: any, @Body() dto: BecomeDriverDto) {
    return this.authService.becomeDriver(req.user.userId, dto.fullName);
  }

  @Post('roles/switch')
  @UseGuards(AuthGuard('jwt'))
  switchRole(@Req() req: any, @Body() dto: SwitchRoleDto) {
    return this.authService.switchRole(req.user.userId, dto.role as UserRole);
  }
}
