import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ApiReturn, FileProgress, RtorrentTorrent } from '@seed-me-home/models';
import { Observable, ReplaySubject, Subject } from 'rxjs';
import { NotificationService } from '../../notification/notification.service';
import { ProgressService } from '../../live-progress/progress.service';
import { RefreshService } from '../../refresh/refresh.service';

@Injectable({
  providedIn: 'root',
})
export class RtorrentTorrentsService {
  private static REFRESH_EVERY = 60 * 1000;
  private static _refreshIsRunning = false;

  API_URL = '/api/rtorrent/torrents';

  private readonly currentTorrentsSubject: Subject<RtorrentTorrent[]>;
  private torrents: RtorrentTorrent[];

  //noinspection JSUnusedLocalSymbols
  constructor(
    private readonly httpClient: HttpClient,
    private readonly _notificationService: NotificationService,
    private readonly _refreshService: RefreshService,
    private readonly _progressService: ProgressService
  ) {
    this.currentTorrentsSubject = new ReplaySubject<RtorrentTorrent[]>(1);

    this._progressService.progressObservable().subscribe((progress) => this._updateProgress(progress));
    this._progressService.addNeed(
      () => this.currentTorrentsSubject.observers.length > 0 && this.torrents?.some((torrent) => torrent.complete && torrent.shouldDownload && torrent.downloaded < torrent.size)
    );
    this._progressService.changedObservable().subscribe(() => this._forceRefreshTorrents());
  }

  private _setTorrents(torrents: RtorrentTorrent[]) {
    this.torrents = torrents;
    this.currentTorrentsSubject.next(torrents);
    this._progressService.follow();
  }

  private _updateProgress(progress: FileProgress[]) {
    let isUpdated = false;
    this.torrents?.forEach((torrent) => {
      torrent.files?.forEach((file) => {
        const p = progress.find(({ path, size }) => `/${file.fullpath}`.endsWith(`/${path}`) && +size === +file.size);
        if (p) {
          file.downloaded = p.downloaded;
          isUpdated = true;
        }
      });
      if (torrent.files?.length) {
        torrent.downloaded = torrent.files.reduce((sum, file) => sum + (file.downloaded ?? 0), 0);
      }
    });
    if (isUpdated) {
      this.currentTorrentsSubject.next(this.torrents);
    }
  }

  private _refreshTorrents(noTimeout = false) {
    if (this.currentTorrentsSubject.observers.length > 0) {
      this._refreshService.setRefreshing(true);
      RtorrentTorrentsService._refreshIsRunning = true;
      this._loadTorrents()
        .then((torrents) => {
          RtorrentTorrentsService._refreshIsRunning = false;
          this._setTorrents(torrents);
          if (!noTimeout) {
            setTimeout(() => {
              this._refreshTorrents();
            }, RtorrentTorrentsService.REFRESH_EVERY);
            this._refreshService.setRefreshingTimout(RtorrentTorrentsService.REFRESH_EVERY / 1000, () => this._forceRefreshTorrents());
          }
          this._refreshService.setRefreshing(false);
        })
        .catch(() => {
          RtorrentTorrentsService._refreshIsRunning = false;
          if (!noTimeout) {
            setTimeout(() => {
              this._refreshTorrents();
            }, RtorrentTorrentsService.REFRESH_EVERY);
            this._refreshService.setRefreshingTimout(RtorrentTorrentsService.REFRESH_EVERY / 1000, () => this._forceRefreshTorrents());
          }
          this._refreshService.setRefreshing(false);
        });
    }
  }

  /**
   * force refreshing of file (without
   */
  private _forceRefreshTorrents() {
    this._refreshTorrents(true);
  }

  /**
   * Load the Torrents from backend
   */
  private _loadTorrents(): Promise<RtorrentTorrent[]> {
    return new Promise<RtorrentTorrent[]>((resolve, reject) => {
      this.httpClient
        .get<ApiReturn>(this.API_URL)
        .toPromise()
        .then((data: ApiReturn) => {
          const value = data.data as RtorrentTorrent[];
          resolve(value);
        })
        .catch((error) => {
          this._notificationService.handleError(error);
          reject(error);
        });
    });
  }

  /**
   * Initialize the loading of torrents
   * @param forceRelaunch Should force the restarting (should be only useful for tests)
   */
  startLoadingTorrents(forceRelaunch = false) {
    // this.logger.debug('startLoadingStats ' + RtorrentTorrentsService._refreshIsRunning);

    if (forceRelaunch) {
      RtorrentTorrentsService._refreshIsRunning = false;
    }

    if (!RtorrentTorrentsService._refreshIsRunning) {
      this._refreshTorrents();
    }
  }

  /**
   * Subscribe to know change on this
   */
  currentTorrentsObservable(): Observable<RtorrentTorrent[]> {
    return this.currentTorrentsSubject;
  }

  /**
   * Pause a torrent in backend
   */
  pauseTorrent(hash: string) {
    this.httpClient
      .put<ApiReturn>(`${this.API_URL}/${hash}/pause`, {})
      .toPromise()
      .then((data: ApiReturn) => {
        const torrents = data.data as RtorrentTorrent[];
        this._setTorrents(torrents);
      })
      .catch((error) => {
        this._notificationService.handleError(error);
      });
  }

  /**
   * Start a torrent in backend
   */
  startTorrent(hash: string) {
    this.httpClient
      .put<ApiReturn>(`${this.API_URL}/${hash}/start`, {})
      .toPromise()
      .then((data: ApiReturn) => {
        const torrents = data.data as RtorrentTorrent[];
        this._setTorrents(torrents);
      })
      .catch((error) => {
        this._notificationService.handleError(error);
      });
  }

  /**
   * Remove a torrent in backend
   */
  removeTorrent(hash: string) {
    this.httpClient
      .delete<ApiReturn>(`${this.API_URL}/${hash}`, {})
      .toPromise()
      .then((data: ApiReturn) => {
        const torrents = data.data as RtorrentTorrent[];
        this._setTorrents(torrents);
      })
      .catch((error) => {
        this._notificationService.handleError(error);
      });
  }

  /**
   * Add info to backend to download locally or not the torrent
   * @param hash
   * @param should
   */
  shouldGetFromSeeBox(hash: string, should: boolean) {
    this.httpClient
      .put<ApiReturn>(`${this.API_URL}/${hash}/shouldDownload/${should}`, {})
      .toPromise()
      .then((data: ApiReturn) => {
        const torrents = data.data as RtorrentTorrent[];
        this._setTorrents(torrents);
      })
      .catch((error) => {
        this._notificationService.handleError(error);
      });
  }
}
