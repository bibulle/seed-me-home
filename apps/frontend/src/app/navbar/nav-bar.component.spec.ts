import { waitForAsync, ComponentFixture, inject, TestBed } from '@angular/core/testing';

import { NavBarComponent, NavBarModule } from './nav-bar.component';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { APP_BASE_HREF } from '@angular/common';
import { HttpClientModule } from '@angular/common/http';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { DefaultLangChangeEvent, LangChangeEvent, TranslateService, TranslationChangeEvent } from '@ngx-translate/core';
import { BehaviorSubject, Observable, of, Subject } from 'rxjs';
import { EventEmitter } from '@angular/core';
import { AuthGuard } from '../authent/auth.guard';
import { NGXLogger } from 'ngx-logger';
import { NGXLoggerMock } from 'ngx-logger/testing';
import { Config, UserService } from '../user/user.service';
import { Environment, User } from '@seed-me-home/models';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer, HAMMER_LOADER } from '@angular/platform-browser';
import { EnvironmentService } from '../utils/env/environment.service';
import { NotificationService } from '../notification/notification.service';

describe('NavBarComponent', () => {
  let component: NavBarComponent;
  let fixture: ComponentFixture<NavBarComponent>;
  let authGard: AuthGuard;
  let userService: UserServiceMock;
  let environmentService: EnvironmentServiceMock;
  let notificationService: NotificationService;

  beforeEach(() => {
    //noinspection JSIgnoredPromiseFromCall
    TestBed.configureTestingModule({
      imports: [RouterTestingModule, NavBarModule, HttpClientModule, HttpClientTestingModule],
      declarations: [],
      providers: [
        { provide: APP_BASE_HREF, useValue: '/' },
        { provide: HAMMER_LOADER, useValue: () => new Promise(() => {}) },
        { provide: TranslateService, useClass: TranslateServiceStub },
        { provide: NGXLogger, useClass: NGXLoggerMock },
        { provide: UserService, useClass: UserServiceMock },
        { provide: EnvironmentService, useClass: EnvironmentServiceMock },
        { provide: NotificationService, useClass: NotificationServiceMock },
        AuthGuard,
      ],
    }).compileComponents();
  });

  beforeEach(inject([MatIconRegistry, DomSanitizer], (matIconRegistry: MatIconRegistry, domSanitizer: DomSanitizer) => {
    matIconRegistry
      .addSvgIcon('flag_fr', domSanitizer.bypassSecurityTrustResourceUrl('/assets/images/fr.svg'))
      .addSvgIcon('flag_us', domSanitizer.bypassSecurityTrustResourceUrl('/assets/images/us.svg'));

    authGard = TestBed.inject(AuthGuard);
    userService = TestBed.inject(UserService) as unknown as UserServiceMock;
    environmentService = TestBed.inject(EnvironmentService) as unknown as EnvironmentServiceMock;
    notificationService = TestBed.inject(NotificationService);
    jest.spyOn(authGard, 'canActivate').mockImplementation(() => {
      return new Promise<boolean>((resolve) => {
        resolve(true);
      });
    });

    fixture = TestBed.createComponent(NavBarComponent);
    component = fixture.componentInstance;

    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should have Title, LOGIN button if no user', () => {
    const compiled = fixture.debugElement.nativeElement;

    expect(compiled.querySelectorAll('.nav-bar-header a').length).toEqual(2);

    // first is title button
    expect(compiled.querySelectorAll('.nav-bar-header a')[0].textContent).toContain('[this is a fake translation of title][this is a fake translation of version]');

    // face icon and login label
    expect(compiled.querySelectorAll('.nav-bar-header a')[1].textContent).toContain('face[this is a fake translation of label.login]');
  });

  it('should have Title, SEEDS and FILES button if user', () => {
    const compiled = fixture.debugElement.nativeElement;

    userService.user$.next({
      name: 'name',
      family_name: 'family_name',
      given_name: 'given_name',
      locale: 'en',
      picture: 'picture_url',
      provider: 'google',
      providerId: '12345678',
      isAdmin: true,
    });

    fixture.detectChanges();

    // first is title button
    expect(compiled.querySelector('.nav-bar-header a').textContent).toContain('[this is a fake translation of title][this is a fake translation of version]');

    expect(compiled.querySelectorAll('.nav-bar-header a').length).toEqual(3);

    // home icon and seeds label
    expect(compiled.querySelectorAll('.nav-bar-header a')[1].textContent).toContain('home[this is a fake translation of label.seeds]');

    // folder icon and files label
    expect(compiled.querySelectorAll('.nav-bar-header a')[2].textContent).toContain('folder[this is a fake translation of label.files]');
  });

  it('should hide SEEDS without seedbox, and keep the current page selected', async () => {
    const links = () => component.linksLeft.map((l) => [l.path, l.selected]);
    await fixture.ngZone.run(() => TestBed.inject(Router).navigateByUrl('/files'));
    userService.user$.next({ isAdmin: true } as User);
    expect(links()).toEqual([
      ['seeds', false],
      ['files', true],
    ]);

    environmentService.environment$.next(new Environment(false));
    expect(links()).toEqual([['files', true]]);
  });

  it('navigate to a button and it become accent', waitForAsync(() => {
    const compiled = fixture.debugElement.nativeElement;

    userService.user$.next({
      name: 'name',
      family_name: 'family_name',
      given_name: 'given_name',
      locale: 'en',
      picture: 'picture_url',
      provider: 'google',
      providerId: '12345678',
      isAdmin: true,
    });

    fixture.ngZone.run(() => {
      fixture.detectChanges();

      // for now, seeds shouldn't be selected
      expect(compiled.querySelectorAll('.nav-bar-header a')[1].classList).not.toContain('mat-accent');

      // click on the seeds button
      compiled.querySelectorAll('.nav-bar-header a')[2].click();
      fixture.detectChanges();
      fixture.detectChanges();

      // now, seeds should be selected
      expect(compiled.querySelectorAll('.nav-bar-header a')[2].classList).toContain('mat-accent');
    });
  }));

  it('button update should appear if necessary and click should reload', () => {
    const compiled = fixture.debugElement.nativeElement;

    expect(compiled.querySelectorAll('#nav-bar-reload').length).toEqual(0);
    expect(jest.spyOn(notificationService, 'error')).toHaveBeenCalledTimes(0);

    environmentService.versionChanged$.next(true);
    fixture.detectChanges();

    expect(compiled.querySelectorAll('#nav-bar-reload').length).toEqual(1);
    expect(jest.spyOn(notificationService, 'error')).toHaveBeenCalledTimes(1);

    const location: Location = window.location;
    delete window.location;
    window.location = {
      ...location,
      reload: jest.fn(),
    };

    compiled.querySelector('#nav-bar-reload').click();
    fixture.detectChanges();

    expect(window.location.reload).toHaveBeenCalledTimes(1);
  });
});

class UserServiceMock {
  user$: Subject<User> = new Subject<User>();
  config$: Subject<Config> = new Subject<Config>();
  //noinspection JSUnusedGlobalSymbols
  userObservable(): Observable<User> {
    return this.user$;
  }
  //noinspection JSUnusedGlobalSymbols
  configObservable(): Observable<Config> {
    return this.config$;
  }
  isAuthenticate() {
    return true;
  }
}
class EnvironmentServiceMock {
  versionChanged$: Subject<boolean> = new Subject<boolean>();
  environment$ = new BehaviorSubject<Environment>(new Environment());
  environmentChangedObservable(): Observable<Environment> {
    return this.environment$;
  }
  //noinspection JSUnusedGlobalSymbols
  versionChangedObservable(): Observable<boolean> {
    return this.versionChanged$;
  }
}
class NotificationServiceMock {
  error() {}
}
class TranslateServiceStub {
  //noinspection JSUnusedGlobalSymbols
  public onTranslationChange: EventEmitter<TranslationChangeEvent> = new EventEmitter();
  //noinspection JSUnusedGlobalSymbols
  public onLangChange: EventEmitter<LangChangeEvent> = new EventEmitter();
  //noinspection JSUnusedGlobalSymbols
  public onDefaultLangChange: EventEmitter<DefaultLangChangeEvent> = new EventEmitter();
  public use() {}
  //noinspection JSMethodCanBeStatic
  public get(key: any): any {
    return of('[this is a fake translation of ' + key + ']');
  }
}
