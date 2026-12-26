import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DirectDownload } from '@seed-me-home/models';
import { NotificationService } from '../../notification/notification.service';
import { DirectDownloadService } from './direct-download.service';

describe('DirectDownloadService', () => {
  const answer = { data: [{ url: 'https://example.com/abc', downloadStarted: '2022-08-01T10:00:00.000Z' }] };
  const flushPromises = () => new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));
  const handleError = jest.fn();
  let service: DirectDownloadService;
  let httpMock: HttpTestingController;
  let received: DirectDownload[][];

  beforeEach(() => {
    jest.useFakeTimers();
    handleError.mockReset();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: NotificationService, useValue: { handleError } }],
    });
    service = TestBed.inject(DirectDownloadService);
    httpMock = TestBed.inject(HttpTestingController);
    received = [];
  });

  afterEach(() => {
    httpMock.verify();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  const subscribe = () => service.currentDownloadsObservable().subscribe((downloads) => received.push(downloads));

  it('should not load anything without subscriber', () => {
    service.startLoadingDownloads(true);
    httpMock.expectNone(service.API_URL);
  });

  it('should load the downloads, then refresh them every minute', async () => {
    subscribe();
    service.startLoadingDownloads(true);
    httpMock.expectOne(service.API_URL).flush(answer);
    await flushPromises();
    expect(received).toEqual([[{ url: 'https://example.com/abc', downloadStarted: new Date('2022-08-01T10:00:00.000Z') }]]);

    jest.advanceTimersByTime(59 * 1000);
    httpMock.expectNone(service.API_URL);
    jest.advanceTimersByTime(1000);
    httpMock.expectOne(service.API_URL);
  });

  it('should show the errors and keep refreshing', async () => {
    subscribe();
    service.startLoadingDownloads(true);
    httpMock.expectOne(service.API_URL).flush(null, { status: 500, statusText: 'KO' });
    await flushPromises();
    expect(handleError).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(60 * 1000);
    httpMock.expectOne(service.API_URL);
  });

  it.each([
    ['add', () => service.addUrl('https://example.com/abc')],
    ['remove', () => service.removeDownload('https://example.com/abc')],
  ])('%s should call the backend, then refresh', async (action, call) => {
    subscribe();
    const result = call();
    const req = httpMock.expectOne(`/api/direct/${action}`);
    expect(req.request.body).toEqual({ url: 'https://example.com/abc' });
    req.flush({});
    await result;
    httpMock.expectOne(service.API_URL);
  });

  it.each([
    ['add', () => service.addUrl('https://example.com/abc')],
    ['remove', () => service.removeDownload('https://example.com/abc')],
  ])('%s should show the errors', async (action, call) => {
    const result = call();
    httpMock.expectOne(`/api/direct/${action}`).flush(null, { status: 400, statusText: 'KO' });
    await expect(result).rejects.toMatchObject({ status: 400 });
    expect(handleError).toHaveBeenCalledTimes(1);
  });
});
