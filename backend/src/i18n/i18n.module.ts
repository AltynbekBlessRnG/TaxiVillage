import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { LanguageInterceptor } from './language.interceptor';
import { LanguageService } from './language.service';

@Global()
@Module({
  providers: [LanguageService, { provide: APP_INTERCEPTOR, useClass: LanguageInterceptor }],
  exports: [LanguageService],
})
export class I18nModule {}
