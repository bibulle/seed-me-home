import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ApiReturn, FileProgress } from '@seed-me-home/models';
import { asyncScheduler, firstValueFrom, Observable, Subject } from 'rxjs';
import { throttleTime } from 'rxjs/operators';

/**
 * Follows the running downloads between two loadings of the lists.
 * The lists are long to build, so only the progress is asked, and only while a displayed list needs it.
 */
@Injectable({
  providedIn: 'root',
})
export class ProgressService {
  static readonly CHECK_EVERY = 2 * 1000;
  static readonly RELOAD_EVERY = 10 * 1000;

  API_URL = '/api/files_api/progress';

  private readonly progressSubject = new Subject<FileProgress[]>();
  private readonly changedSubject = new Subject<void>();
  private readonly needs: (() => boolean)[] = [];

  private running = false;
  private paths: string[];

  constructor(private readonly httpClient: HttpClient) {}

  /** Progress of all the running downloads, every few seconds */
  progressObservable(): Observable<FileProgress[]> {
    return this.progressSubject;
  }

  /**
   * A download has started, finished or stopped: the lists must be loaded again.
   * Not too often, a directory may contain many small files.
   */
  changedObservable(): Observable<void> {
    return this.changedSubject.pipe(throttleTime(ProgressService.RELOAD_EVERY, asyncScheduler, { leading: true, trailing: true }));
  }

  /** Each list tells if it is displayed, with a file waiting or being downloaded */
  addNeed(isNeeded: () => boolean) {
    this.needs.push(isNeeded);
  }

  /** To call after each loading of a list. It stops by itself when no list needs it. */
  follow() {
    if (!this.running) {
      this.running = true;
      this.paths = undefined;
      this._wait();
    }
  }

  private _wait() {
    setTimeout(() => this._check(), ProgressService.CHECK_EVERY);
  }

  private async _check() {
    if (!this.needs.some((isNeeded) => isNeeded())) {
      this.running = false;
      return;
    }
    if (document.hidden) {
      return this._wait();
    }

    let progress: FileProgress[];
    try {
      const answer = await firstValueFrom(this.httpClient.get<ApiReturn>(this.API_URL));
      progress = answer.data as FileProgress[];
    } catch {
      // the next loading of the lists shows the error, and starts again if needed
      this.running = false;
      return;
    }

    const paths = progress.map(({ path }) => path).sort();
    const isChanged = this.paths && this.paths.join('\n') !== paths.join('\n');
    this.paths = paths;

    if (progress.length > 0) {
      this.progressSubject.next(progress);
    }
    if (isChanged) {
      this.changedSubject.next();
    }
    this._wait();
  }
}
