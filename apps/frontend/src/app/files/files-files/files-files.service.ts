import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ApiReturn, DownloadLink, FileMove, FileMoveStatus, FileProgress, FilesFile, MoveType } from '@seed-me-home/models';
import { NGXLogger } from 'ngx-logger';
import { firstValueFrom, Observable, ReplaySubject, Subject } from 'rxjs';
import { String } from 'typescript-string-operations';
import { NotificationService } from '../../notification/notification.service';
import { ProgressService } from '../../live-progress/progress.service';
import { RefreshService } from '../../refresh/refresh.service';
import { FilesCleanerService } from '../files-cleaner/files-cleaner.service';

@Injectable({
  providedIn: 'root',
})
export class FilesFilesService {
  private static REFRESH_EVERY = 21 * 1000;
  private static MOVE_CHECK_EVERY = 2 * 1000;
  private static _refreshIsRunning = false;

  API_URL_LOCAL = '/api/files_api/local';
  API_URL_NAS = '/api/files_api/nas';
  API_URL_REMOVE = '/api/files_api/remove';
  API_URL_DOWNLOAD_LINK = '/api/files_api/download-link';
  API_URL_MOVE = '/api/files_api/move';

  private readonly currentFilesSubjectLocal: Subject<FilesFile>;
  private readonly currentFilesSubjectNas: Subject<FilesFile>;
  private filesLocal: FilesFile;

  //noinspection JSUnusedLocalSymbols
  constructor(
    private readonly httpClient: HttpClient,
    private readonly _notificationService: NotificationService,
    private readonly logger: NGXLogger,
    private readonly _fileCleanerService: FilesCleanerService,
    private readonly _refreshService: RefreshService,
    private readonly _progressService: ProgressService
  ) {
    this.currentFilesSubjectLocal = new ReplaySubject<FilesFile>(1);
    this.currentFilesSubjectNas = new ReplaySubject<FilesFile>(1);

    this._progressService.progressObservable().subscribe((progress) => this._updateProgress(progress));
    this._progressService.addNeed(() => this.currentFilesSubjectLocal.observers.length > 0 && this.filesLocal?.downloaded < this.filesLocal?.size);
    this._progressService.changedObservable().subscribe(() => this._forceRefreshFiles());
  }

  private _updateProgress(progress: FileProgress[]) {
    if (this.filesLocal) {
      const byPath = new Map(progress.map((p) => [`${this.filesLocal.fullpath.replace(/\/$/, '')}/${p.path}.part`, p]));
      this._updateFile(this.filesLocal, byPath);
      this.currentFilesSubjectLocal.next(this.filesLocal);
    }
  }

  private _updateFile(file: FilesFile, byPath: Map<string, FileProgress>) {
    if (file.isDirectory) {
      file.children.forEach((child) => this._updateFile(child, byPath));
      file.downloaded = file.children.reduce((sum, child) => sum + child.downloaded, 0);
      return;
    }
    const progress = byPath.get(file.fullpath);
    if (progress) {
      file.downloaded = progress.downloaded;
      file.downloadStarted = progress.downloadStarted;
    }
  }

  private _refreshFiles(noTimeout = false) {
    // console.log("_refreshFiles");
    if (this.currentFilesSubjectLocal.observers.length + this.currentFilesSubjectNas.observers.length > 0) {
      this._refreshService.setRefreshing(true);
      FilesFilesService._refreshIsRunning = true;
      this._loadFiles()
        .then((filesTable) => {
          FilesFilesService._refreshIsRunning = false;
          //this.logger.debug(filesTable[0]);
          this.filesLocal = filesTable[0];
          this.currentFilesSubjectLocal.next(filesTable[0]);
          this._progressService.follow();
          this.currentFilesSubjectNas.next(filesTable[1]);
          if (!noTimeout) {
            setTimeout(() => {
              this._refreshFiles();
            }, FilesFilesService.REFRESH_EVERY);
            this._refreshService.setRefreshingTimout(FilesFilesService.REFRESH_EVERY / 1000, () => this._forceRefreshFiles());
          }
          this._refreshService.setRefreshing(false);
        })
        .catch(() => {
          FilesFilesService._refreshIsRunning = false;
          if (!noTimeout) {
            setTimeout(() => {
              this._refreshFiles();
            }, FilesFilesService.REFRESH_EVERY);
            this._refreshService.setRefreshingTimout(FilesFilesService.REFRESH_EVERY / 1000, () => {
              this._forceRefreshFiles();
            });
          }
          this._refreshService.setRefreshing(false);
        });
    }
  }

  /**
   * force refreshing of file (without
   */
  private _forceRefreshFiles() {
    this._refreshFiles(true);
  }

  /**
   * Load the files from backend
   */
  private _loadFiles(): Promise<FilesFile[]> {
    return Promise.all([
      new Promise<FilesFile>((resolve, reject) => {
        this.httpClient
          .get<ApiReturn>(this.API_URL_LOCAL)
          .toPromise()
          .then((data: ApiReturn) => {
            //this.logger.debug(data);
            const value = data.data as FilesFile;
            resolve(value);
          })
          .catch((error) => {
            //console.log(error);
            if (error && error.error && error.error.message === 'File not found') {
              error.error = new ErrorEvent('HTTP_ERROR', {
                error: new Error('Http error'),
                message: 'Local not found',
              });
            }
            this._notificationService.handleError(error);
            reject(error);
          });
      }),
      new Promise<FilesFile>((resolve, reject) => {
        this.httpClient
          .get<ApiReturn>(this.API_URL_NAS)
          .toPromise()
          .then((data: ApiReturn) => {
            //this.logger.debug(data);
            const value = data.data as FilesFile;
            resolve(value);
          })
          .catch((error) => {
            if (error && error.error && error.error.message === 'File not found') {
              error.error = new ErrorEvent('HTTP_ERROR', {
                error: new Error('Http error'),
                message: 'Nas not found',
              });
            }
            this._notificationService.handleError(error);
            reject(error);
          });
      }),
    ]);
  }

  /**
   * Initialize the loading of stats
   * @param forceRelaunch Should force the restarting (should be only useful for tests)
   */
  startLoadingStats(forceRelaunch = false) {
    // this.logger.debug('startLoadingStats ' + RtorrentTorrentsService._refreshIsRunning);

    if (forceRelaunch) {
      FilesFilesService._refreshIsRunning = false;
    }

    if (!FilesFilesService._refreshIsRunning) {
      this._refreshFiles();
    }
  }

  /**
   * Subscribe to know change on this
   */
  currentFilesObservableLocal(): Observable<FilesFile> {
    return this.currentFilesSubjectLocal;
  }

  currentFilesObservableNas(): Observable<FilesFile> {
    return this.currentFilesSubjectNas;
  }

  removeFile(fullpath: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.httpClient
        .post(this.API_URL_REMOVE, { fullpath: fullpath })
        .toPromise()
        .then(() => {
          //this.logger.debug('removeFile OK');
          // the removed file must not come back with the next progress
          this.filesLocal = undefined;
          resolve();
        })
        .catch((error) => {
          //this.logger.debug('removeFile KO');
          this._notificationService.handleError(error);
          reject(error);
        });
    });
  }

  /**
   * Get a temporary url to download a file
   */
  getDownloadUrl(fullpath: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      this.httpClient
        .post<ApiReturn>(this.API_URL_DOWNLOAD_LINK, { fullpath: fullpath })
        .toPromise()
        .then((data: ApiReturn) => {
          resolve((data.data as DownloadLink).url);
        })
        .catch((error) => {
          this._notificationService.handleError(error);
          reject(error);
        });
    });
  }

  /**
   * Move a file, and wait for the real end of the move
   */
  async moveFile(result: FileMove): Promise<void> {
    try {
      const answer = await firstValueFrom(this.httpClient.post<ApiReturn>(this.API_URL_MOVE, result));
      await this._waitForMove(answer.data as FileMoveStatus);
    } catch (error) {
      this._notificationService.handleError(error);
      throw error;
    } finally {
      this._forceRefreshFiles();
    }
  }

  private async _waitForMove(move: FileMoveStatus) {
    while (move && !move.done) {
      await new Promise((resolve) => setTimeout(resolve, FilesFilesService.MOVE_CHECK_EVERY));
      try {
        const answer = await firstValueFrom(this.httpClient.get<ApiReturn>(`${this.API_URL_MOVE}/${move.id}`));
        move = answer.data as FileMoveStatus;
      } catch (error) {
        // the backend cannot be reached for now: the move may still be running
        if (![0, 502, 503, 504].includes(error.status)) {
          throw error;
        }
      }
    }
  }

  calculateTrgPath(sourcePath: string, sourceFullPath: string): FileMove {
    const ret: FileMove = {
      sourcePath: sourcePath,
      sourceFullPath: sourceFullPath,
      targetPath: sourcePath,
      targetType: MoveType.movies,
    };

    // test if series
    const series_matcher = [/(.+)[ .]+[s]([0-9]+)[e]([0-9]+)[ -.]*(.*)[.]([^.]*)/i, /(.+)[ .]+([0-9]+)[-.x]([0-9]+)[ -.]*(.*)[.]([^.]*)/i];

    const tv_shows_format = '${seriesName}/Season ${seasonNum1}/${seriesName} S${seasonNum}E${episodeNum}${episodeName}.${extension}';

    this._fileCleanerService.getCleaners().forEach((str) => {
      const regexp = new RegExp(`[ .-]*${str}([ .-]*)`, 'i');
      ret.targetPath = ret.targetPath.replace(regexp, '$1');
    });

    while (ret.targetPath.match(/[.]([^.]*[.][^.]+$)/)) {
      ret.targetPath = ret.targetPath.replace(/[.]([^.]*[.][^.]+$)/, ' $1');
    }
    ret.targetPath = ret.targetPath.replace(/ ([0-9][0-9][0-9][0-9])([.][^.]+$)/, ' ($1)$2');

    series_matcher.forEach((matcher) => {
      if (ret.targetPath.match(matcher)) {
        const seriesName = matcher.exec(ret.targetPath)[1];
        const seasonNum = matcher.exec(ret.targetPath)[2];
        const episodeNum = matcher.exec(ret.targetPath)[3];
        const episodeName = matcher.exec(ret.targetPath)[4];
        const extension = matcher.exec(ret.targetPath)[5];

        ret.targetPath = tv_shows_format
          .replace(/[$]{seriesName}/gi, seriesName)
          .replace(/[$]{seasonNum1}/gi, String.Format('{0:0}', seasonNum))
          .replace(/[$]{seasonNum}/gi, String.Format('{0:00}', seasonNum))
          .replace(/[$]{episodeNum}/gi, String.Format('{0:00}', episodeNum))
          .replace(/[$]{episodeName}/gi, episodeName ? ' ' + episodeName : '')
          .replace(/[$]{extension}/gi, extension);

        ret.targetType = MoveType.series;
      }
    });

    return ret;
  }
}
