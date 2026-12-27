import { BrowserModule } from '@angular/platform-browser';
import { NgModule } from '@angular/core';

import { AppComponent } from './app.component';
import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { MaterialModule } from './material.module';
import { AppRoutingModule } from './app-routing.module';
import { AuthGuard, AuthGuardAdmin } from './authent/auth.guard';
import { SeedsModule } from './seeds/seeds.component';
import { NotFoundModule } from './not-found/not-found.component';
import { NavBarModule } from './navbar/nav-bar.component';
import { TranslateHttpLoader } from '@ngx-translate/http-loader';
import { MissingTranslationHandler, MissingTranslationHandlerParams, TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { CommonModule, registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import localeEn from '@angular/common/locales/en';
import { FilesModule } from './files/files.component';
import { NotificationService } from './notification/notification.service';
import { LoggerModule, NGXLogger, NgxLoggerLevel, TOKEN_LOGGER_SERVER_SERVICE } from 'ngx-logger';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { UserService } from './user/user.service';
import { LoggerServerService } from './utils/logger/logger-server.service';
import { JwtModule } from '@auth0/angular-jwt';
import { RefreshTokenInterceptor } from './interceptors/refresh-token.interceptor';
import { EnvironmentInterceptor } from './interceptors/environment.interceptor';

export class MyMissingTranslationHandler implements MissingTranslationHandler {
  constructor(private readonly logger: NGXLogger) {}

  handle(params: MissingTranslationHandlerParams) {
    this.logger.warn('Missing translation', params.key);
    return '?' + params.key + '?';
  }
}

registerLocaleData(localeFr, 'fr');
registerLocaleData(localeEn, 'en');

@NgModule({
  declarations: [AppComponent],
  bootstrap: [AppComponent],
  exports: [],
  imports: [
    BrowserModule,
    CommonModule,
    JwtModule.forRoot({
      config: {
        tokenGetter: UserService.tokenGetter,
        allowedDomains: ['localhost:4002' as string | 'localhost:4002' as string | RegExp, 'seeds.bibulle.fr', new RegExp('^null$')],
        //        allowedDomains: new Array(new RegExp('^null$'))
      },
    }),
    MaterialModule,
    BrowserAnimationsModule,
    AppRoutingModule,
    NavBarModule,
    SeedsModule,
    FilesModule,
    NotFoundModule,
    TranslateModule.forRoot({
      loader: {
        provide: TranslateLoader,
        useFactory: HttpLoaderFactory,
        deps: [HttpClient],
      },
      missingTranslationHandler: {
        provide: MissingTranslationHandler,
        useClass: MyMissingTranslationHandler,
        deps: [NGXLogger],
      },
      // useDefaultLang: false
    }),
    LoggerModule.forRoot(
      {
        serverLoggingUrl: 'api/logs',
        level: NgxLoggerLevel.DEBUG,
        serverLogLevel: NgxLoggerLevel.WARN,
      },
      { serverProvider: { provide: TOKEN_LOGGER_SERVER_SERVICE, useClass: LoggerServerService } }
    ),
  ],
  providers: [
    AuthGuard,
    AuthGuardAdmin,
    NotificationService,
    {
      provide: HTTP_INTERCEPTORS,
      useClass: RefreshTokenInterceptor,
      multi: true,
    },
    { provide: HTTP_INTERCEPTORS, useClass: EnvironmentInterceptor, multi: true },
    provideHttpClient(withXhr(), withInterceptorsFromDi()),
  ],
})
export class AppModule {}

export function HttpLoaderFactory(http: HttpClient) {
  return new TranslateHttpLoader(http);
}
