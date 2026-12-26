import { WindowService } from '../utils/window/window.service';
import { CommonModule } from '@angular/common';
import { Component, NgModule, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { User, Environment } from '@seed-me-home/models';
import { Subscription } from 'rxjs';
import { AppRoutingModule } from '../app-routing.module';
import { NotificationModule, NotificationService } from '../notification/notification.service';
import { RefreshModule } from '../refresh/refresh.module';
import { UserModule } from '../user/user.module';
import { UserService } from '../user/user.service';
import { EnvironmentService } from '../utils/env/environment.service';

@Component({
  selector: 'seed-me-home-nav-bar',
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class NavBarComponent implements OnInit, OnDestroy {
  linksLeft: {
    path: string;
    label: string;
    icon: string;
    iconType: string;
    selected: boolean;
  }[] = [];
  linksRight: {
    path: string;
    label: string;
    icon: string;
    iconType: string;
    selected: boolean;
  }[] = [];

  user: User;
  private _currentUserSubscription: Subscription;

  version = new Environment().version;
  updateNeeded = false;
  private _currentVersionChangedSubscription: Subscription;

  private _hasTorrent = false;
  private _currentEnvironmentSubscription: Subscription;

  constructor(private _router: Router, private _userService: UserService, private _envService: EnvironmentService, private _notificationService: NotificationService) {
    this._router.events.subscribe((data) => {
      //console.log(data.constructor.name);
      if (data instanceof NavigationEnd) {
        this.linksLeft.forEach((link) => {
          link.selected = '/' + link.path === data.urlAfterRedirects;
        });
        this.linksRight.forEach((link) => {
          link.selected = '/' + link.path === data.urlAfterRedirects;
        });
      }
    });
  }

  ngOnInit() {
    this._currentUserSubscription = this._userService.userObservable().subscribe((user) => {
      //console.log(this.user);
      this.user = user;
      this.calculateMenus();
    });
    this._currentVersionChangedSubscription = this._envService.versionChangedObservable().subscribe((versionChanged) => {
      this.updateNeeded = versionChanged;
      if (this.updateNeeded) {
        this._notificationService.error('update-needed | translate');
      }
    });
    // received again with each answer of the backend
    this._currentEnvironmentSubscription = this._envService.environmentChangedObservable().subscribe((environment) => {
      if (this._hasTorrent !== environment.hasTorrent) {
        this._hasTorrent = environment.hasTorrent;
        if (this.user) {
          this.calculateMenus();
        }
      }
    });
  }

  ngOnDestroy(): void {
    if (this._currentEnvironmentSubscription) {
      this._currentEnvironmentSubscription.unsubscribe();
    }
    if (this._currentUserSubscription) {
      this._currentUserSubscription.unsubscribe();
    }
    if (this._currentVersionChangedSubscription) {
      this._currentVersionChangedSubscription.unsubscribe();
    }
  }

  private calculateMenus() {
    const newLinksLeft: {
      path: string;
      label: string;
      icon: string;
      iconType: string;
      selected: boolean;
    }[] = [];
    const newLinksRight: {
      path: string;
      label: string;
      icon: string;
      iconType: string;
      selected: boolean;
    }[] = [];
    if (this._userService.isAuthenticate()) {
      this._router.config.forEach((obj) => {
        if (!obj.redirectTo && obj.data && obj.data['menu'] && (!obj.data['onlyAdmin'] || this.user.isAdmin) && (!obj.data['onlyTorrent'] || this._hasTorrent)) {
          if (obj.data['right']) {
            newLinksRight.push({
              path: obj.path,
              label: obj.data['label'],
              icon: obj.data['icon'],
              iconType: obj.data['iconType'],
              selected: '/' + obj.path === this._router.url,
            });
          } else {
            newLinksLeft.push({
              path: obj.path,
              label: obj.data['label'],
              icon: obj.data['icon'],
              iconType: obj.data['iconType'],
              selected: '/' + obj.path === this._router.url,
            });
          }
        }
      });
    }
    this.linksLeft = newLinksLeft;
    this.linksRight = newLinksRight;
  }

  update() {
    WindowService.reload();
  }
}

@NgModule({
  imports: [TranslateModule, CommonModule, MatButtonModule, MatIconModule, MatToolbarModule, MatTooltipModule, AppRoutingModule, NotificationModule, UserModule, RefreshModule],
  declarations: [NavBarComponent],
  exports: [NavBarComponent],
})
export class NavBarModule {}
