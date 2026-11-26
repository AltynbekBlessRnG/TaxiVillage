import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { BadNumberInterceptor } from '../common/bad-number.interceptor';
import { LanguageInterceptor } from './language.interceptor';
import { LanguageService } from './language.service';

@Global()
@Module({
  providers: [
    LanguageService,
    // Outer first: the language one translates what the inner one throws.
    { provide: APP_INTERCEPTOR, useClass: LanguageInterceptor },
    { provide: APP_INTERCEPTOR, useClass: BadNumberInterceptor },
  ],
  exports: [LanguageService],
})
export class I18nModule {}
