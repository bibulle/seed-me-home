import { HttpClientTestingModule } from '@angular/common/http/testing';
import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';

import { SeedsComponent } from './seeds.component';
import { Environment } from '@seed-me-home/models';
import { EnvironmentService } from '../utils/env/environment.service';
import { TranslateModule } from '@ngx-translate/core';
import { RtorrentStatusModule } from './rtorrent-status/rtorrent-status.component';
import { NotificationModule } from '../notification/notification.service';
import { RtorrentTorrentsModule } from './rtorrent-torrents/rtorrent-torrents.component';

describe('SeedsComponent', () => {
  let component: SeedsComponent;
  let fixture: ComponentFixture<SeedsComponent>;

  beforeEach(waitForAsync(() => {
    //noinspection JSIgnoredPromiseFromCall
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, TranslateModule.forRoot(), NotificationModule, RtorrentStatusModule, RtorrentTorrentsModule],
      declarations: [SeedsComponent],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(SeedsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should tell when there is no seedbox', () => {
    expect(fixture.nativeElement.querySelector('.no-seedbox')).toBeNull();

    TestBed.inject(EnvironmentService).setEnvironement(new Environment(false));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.no-seedbox')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('seed-me-home-rtorrent-torrents')).toBeNull();
  });
});
