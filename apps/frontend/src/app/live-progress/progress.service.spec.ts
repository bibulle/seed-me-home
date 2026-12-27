import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FileProgress } from '@seed-me-home/models';
import { ProgressService } from './progress.service';

const flushPromises = () => new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));

describe('ProgressService', () => {
  let service: ProgressService;
  let httpMock: HttpTestingController;
  let received: string[][];
  let changed: number;
  let isNeeded: boolean;

  const progress = (path: string): FileProgress => ({ path, size: 10, downloaded: 5, downloadStarted: new Date(0) });
  const answer = async (...paths: string[]) => {
    jest.advanceTimersByTime(ProgressService.CHECK_EVERY);
    httpMock.expectOne(service.API_URL).flush({ data: paths.map(progress) });
    await flushPromises();
  };
  const expectStopped = () => {
    jest.advanceTimersByTime(10 * ProgressService.CHECK_EVERY);
    httpMock.expectNone(service.API_URL);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(ProgressService);
    httpMock = TestBed.inject(HttpTestingController);
    received = [];
    changed = 0;
    isNeeded = true;
    service.progressObservable().subscribe((p) => received.push(p.map(({ path }) => path)));
    service.changedObservable().subscribe(() => changed++);
    service.addNeed(() => false);
    service.addNeed(() => isNeeded);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('should ask nothing when nothing is followed', () => {
    expectStopped();
  });

  it('should follow the downloads until nothing needs it, and tell the changes', async () => {
    service.follow();
    service.follow();
    await answer();
    expect(changed).toBe(0);
    await answer('a', 'b');
    expect(changed).toBe(1);
    await answer('b', 'a');
    expect(changed).toBe(1);
    expect(received).toEqual([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    isNeeded = false;
    expectStopped();
  });

  it('should not tell too many changes', async () => {
    service.follow();
    await answer();
    await answer('a');
    await answer('b');
    await answer('c');
    expect(changed).toBe(1);
    await answer('c');
    await answer('c');
    await answer('c');
    expect(changed).toBe(2);
  });

  it('should stop when the backend does not answer, and be able to start again', async () => {
    service.follow();
    jest.advanceTimersByTime(ProgressService.CHECK_EVERY);
    httpMock.expectOne(service.API_URL).flush('', { status: 502, statusText: 'Bad Gateway' });
    await flushPromises();
    expectStopped();

    service.follow();
    await answer('a');
    expect(received).toEqual([['a']]);
  });

  it('should ask nothing while the page is hidden', async () => {
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    service.follow();
    expectStopped();
    hidden.mockReturnValue(false);
    await answer('a');
    expect(received).toEqual([['a']]);
  });
});
