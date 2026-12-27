import { TestBed } from '@angular/core/testing';
import { HttpClientModule } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { NotificationModule, NotificationService } from '../../notification/notification.service';
import { NGXLogger } from 'ngx-logger';
import { NGXLoggerMock } from 'ngx-logger/testing';
import { TranslateModule } from '@ngx-translate/core';
import { FilesFilesService } from './files-files.service';
import { MoveType } from '@seed-me-home/models';

const flushPromises = () => {
  return new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));
};

describe('FilesFilesService', () => {
  let service: FilesFilesService;
  let notificationService: NotificationService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientModule, HttpClientTestingModule, NotificationModule, TranslateModule.forRoot()],
      providers: [NotificationService, { provide: NGXLogger, useClass: NGXLoggerMock }],
    });
    service = TestBed.inject(FilesFilesService);
    notificationService = TestBed.inject(NotificationService);
    httpMock = TestBed.inject(HttpTestingController);

    jest.useFakeTimers();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('getFiles', () => {
    const goodAnswer1 = {
      data: {
        path: 'dir1',
        fullpath: 'downloaded_test/dir1',
        size: 100000,
        downloaded: 10000,
        isDirectory: true,
        modifiedDate: new Date(0),
        children: [
          {
            path: 'dir1/file1',
            fullpath: 'downloaded_test/dir1/file1',
            size: 100000,
            downloaded: 10000,
            isDirectory: false,
            modifiedDate: new Date(2),
            children: [],
          },
        ],
      },
    };
    const goodAnswer2 = {
      data: {
        path: 'dir1',
        fullpath: 'downloaded_test/dir1',
        size: 100000,
        downloaded: 50000,
        isDirectory: true,
        modifiedDate: new Date(0),
        children: [
          {
            path: 'dir1/file1',
            fullpath: 'downloaded_test/dir1/file1',
            size: 100000,
            downloaded: 50000,
            isDirectory: false,
            modifiedDate: new Date(5),
            children: [],
          },
        ],
      },
    };

    it('should do nothing if none has subscribed to the event', () => {
      service.startLoadingStats(true);

      httpMock.expectNone(`${service.API_URL_LOCAL}`);
      httpMock.expectNone(`${service.API_URL_NAS}`);

      jest.clearAllTimers();
    });

    it('should return a value if someone subscribe the local event and refresh 10 second later', async () => {
      // This should test the content of the service return
      let callCptLocal = 0;
      service.currentFilesObservableLocal().subscribe((files) => {
        if (callCptLocal % 2 === 0) {
          expect(files).toEqual(goodAnswer1.data);
        } else {
          expect(files).toEqual(goodAnswer2.data);
        }
        callCptLocal++;
      });

      let callCptNas = 0;
      service.currentFilesObservableNas().subscribe((files) => {
        if (callCptNas % 2 === 0) {
          expect(files).toEqual(goodAnswer1.data);
        } else {
          expect(files).toEqual(goodAnswer2.data);
        }
        callCptNas++;
      });

      // start
      service.startLoadingStats(true);

      // immediately get url called
      let req = httpMock.expectOne(`${service.API_URL_LOCAL}`);
      expect(req.request.method).toBe('GET');
      req.flush(goodAnswer1);
      req = httpMock.expectOne(`${service.API_URL_NAS}`);
      expect(req.request.method).toBe('GET');
      req.flush(goodAnswer1);

      // timeout has been called
      await flushPromises();

      // No new request (because we wait 10 seconds)
      httpMock.expectNone(`${service.API_URL_LOCAL}`);
      httpMock.expectNone(`${service.API_URL_NAS}`);

      // Activate the timeout
      jest.runOnlyPendingTimers();

      // immediately get url called
      req = httpMock.expectOne(`${service.API_URL_LOCAL}`);
      expect(req.request.method).toBe('GET');
      req.flush(goodAnswer2);
      req = httpMock.expectOne(`${service.API_URL_NAS}`);
      expect(req.request.method).toBe('GET');
      req.flush(goodAnswer2);

      // a file is being downloaded
      httpMock.expectOne('/api/files_api/progress').flush({ data: [] });

      jest.clearAllTimers();
    });

    it('should follow the running download, then load the files again', async () => {
      const file = (path: string, size: number, downloaded: number, children = []) => ({
        path,
        fullpath: `/downloaded${path}`,
        size,
        downloaded,
        isDirectory: children.length > 0,
        modifiedDate: new Date(0),
        children,
      });
      const load = (downloaded: number) => {
        httpMock
          .expectOne(service.API_URL_LOCAL)
          .flush({ data: file('', 300, 200 + downloaded, [file('/done.mkv', 200, 200), file('/dir', 100, downloaded, [file('/dir/a.mkv.part', 100, downloaded)])]) });
        httpMock.expectOne(service.API_URL_NAS).flush({ data: file('/nas', 0, 0) });
      };
      const received = [];
      service.currentFilesObservableLocal().subscribe((files) => received.push([files.downloaded, files.children[1].downloaded, files.children[1].children[0].downloaded]));

      service.startLoadingStats(true);
      load(10);
      await flushPromises();

      jest.advanceTimersByTime(2000);
      httpMock.expectOne('/api/files_api/progress').flush({ data: [{ path: 'dir/a.mkv', size: 100, downloaded: 60, downloadStarted: new Date(0) }] });
      await flushPromises();

      jest.advanceTimersByTime(2000);
      httpMock.expectOne('/api/files_api/progress').flush({ data: [] });
      await flushPromises();
      load(100);
      await flushPromises();

      expect(received).toEqual([
        [210, 10, 10],
        [260, 60, 60],
        [300, 100, 100],
      ]);
    });

    it('should manage error if http response is Ko (and update after a while)', async () => {
      // Just test the error content for local
      jest.spyOn(notificationService, 'error').mockImplementation((message) => {
        expect(message).toBe('Local not found');
      });

      // Just do nothing but subscribe
      service.currentFilesObservableLocal().subscribe(() => {});

      // start the service
      service.startLoadingStats(true);

      // immediately get url called (and answer error)
      let req = httpMock.expectOne(`${service.API_URL_LOCAL}`);
      expect(req.request.method).toBe('GET');
      req.error(
        new ErrorEvent('HTTP_ERROR', {
          error: new Error('Http error'),
          message: 'File not found',
        })
      );
      req = httpMock.expectOne(`${service.API_URL_NAS}`);
      expect(req.request.method).toBe('GET');
      req.flush(goodAnswer1);

      // timeout has been called
      await flushPromises();
      expect(jest.getTimerCount()).toBe(1);

      // Just test the error content for Nas
      jest.spyOn(notificationService, 'error').mockImplementation((message) => {
        expect(message).toBe('Nas not found');
      });

      // No new request (because we wait 10 seconds)
      httpMock.expectNone(`${service.API_URL_LOCAL}`);
      httpMock.expectNone(`${service.API_URL_NAS}`);

      // Activate the timeout
      jest.runOnlyPendingTimers();

      // immediately get url called
      req = httpMock.expectOne(`${service.API_URL_LOCAL}`);
      expect(req.request.method).toBe('GET');
      req.flush(goodAnswer1);
      req = httpMock.expectOne(`${service.API_URL_NAS}`);
      expect(req.request.method).toBe('GET');
      req.error(
        new ErrorEvent('HTTP_ERROR', {
          error: new Error('Http error'),
          message: 'File not found',
        })
      );

      // Notification service should have been called twice
      await flushPromises();
      expect(jest.spyOn(notificationService, 'error')).toHaveBeenCalledTimes(2);

      jest.clearAllTimers();
    });
  });

  describe('removeFile', () => {
    it('should say ok if http return ok', async () => {
      expect.assertions(2);

      service
        .removeFile('/path')
        .then(() => {
          expect(true).toBe(true);
        })
        .catch(() => {
          expect(true).toBe(false);
        });

      // immediately get url called
      const req = httpMock.expectOne(`${service.API_URL_REMOVE}`);
      expect(req.request.method).toBe('POST');
      req.flush({});
    });

    it('should say ko if http return ko', async () => {
      expect.assertions(4);

      jest.spyOn(notificationService, 'error').mockImplementation((message) => {
        expect(message).toBe('Tested http error');
      });

      service
        .removeFile('/path')
        .then(() => {
          expect(true).toBe(false);
        })
        .catch(() => {
          expect(true).toBe(true);
        });

      // immediately get url called
      const req = httpMock.expectOne(`${service.API_URL_REMOVE}`);
      expect(req.request.method).toBe('POST');
      req.error(
        new ErrorEvent('HTTP_ERROR', {
          error: new Error('Http error'),
          message: 'Tested http error',
        })
      );

      await flushPromises();
      expect(jest.spyOn(notificationService, 'error')).toHaveBeenCalledTimes(1);
    });
  });

  describe('moveFile', () => {
    it('should say ok if http return ok', async () => {
      expect.assertions(2);

      service
        .moveFile({
          sourceFullPath: '/toto/downloaded/path.mkv',
          sourcePath: 'path.mkv',
          targetPath: 'path.mkv',
          targetType: MoveType.movies,
        })
        .then(() => {
          expect(true).toBe(true);
        })
        .catch(() => {
          expect(true).toBe(false);
        });

      // immediately get url called
      const req = httpMock.expectOne(`${service.API_URL_MOVE}`);
      expect(req.request.method).toBe('POST');
      req.flush({});
    });

    it('should say ko if http return ko', async () => {
      expect.assertions(4);

      jest.spyOn(notificationService, 'error').mockImplementation((message) => {
        expect(message).toBe('Tested http error');
      });

      service
        .moveFile({
          sourceFullPath: '/toto/downloaded/path.mkv',
          sourcePath: 'path.mkv',
          targetPath: 'path.mkv',
          targetType: MoveType.movies,
        })
        .then(() => {
          expect(true).toBe(false);
        })
        .catch(() => {
          expect(true).toBe(true);
        });

      // immediately get url called
      const req = httpMock.expectOne(`${service.API_URL_MOVE}`);
      expect(req.request.method).toBe('POST');
      req.error(
        new ErrorEvent('HTTP_ERROR', {
          error: new Error('Http error'),
          message: 'Tested http error',
        })
      );

      await flushPromises();
      expect(jest.spyOn(notificationService, 'error')).toHaveBeenCalledTimes(1);
    });
  });

  describe('moveFile, when it takes time', () => {
    const fileMove = { sourceFullPath: '/downloaded/a.mkv', sourcePath: 'a.mkv', targetPath: 'a.mkv', targetType: MoveType.movies };
    const state = jest.fn();

    beforeEach(async () => {
      state.mockReset();
      service.moveFile(fileMove).then(
        () => state('moved'),
        () => state('failed')
      );
      httpMock.expectOne(service.API_URL_MOVE).flush({ data: { id: '12', done: false } });
      await flushPromises();
    });

    const nextAnswer = async (answer, options = {}) => {
      jest.advanceTimersByTime(2000);
      await flushPromises();
      httpMock.expectOne(`${service.API_URL_MOVE}/12`).flush(answer, options);
      await flushPromises();
    };

    it('should wait for the real end', async () => {
      await nextAnswer({ data: { id: '12', done: false } });
      await nextAnswer(null, { status: 504, statusText: 'Gateway Timeout' });
      expect(state).not.toHaveBeenCalled();

      await nextAnswer({ data: { id: '12', done: true } });
      expect(state.mock.calls).toEqual([['moved']]);
    });

    it('should show the error of a move which fails later', async () => {
      const handleError = jest.spyOn(notificationService, 'handleError').mockImplementation();
      await nextAnswer({ data: { id: '12', done: false } });
      await nextAnswer({ message: 'File cannot be moved' }, { status: 500, statusText: 'Internal Server Error' });

      expect(state.mock.calls).toEqual([['failed']]);
      expect(handleError).toHaveBeenCalledTimes(1);
    });
  });

  describe('getDownloadUrl', () => {
    it('should return the temporary url given by the backend', async () => {
      const result = service.getDownloadUrl('/nas/film.mkv');

      const req = httpMock.expectOne(service.API_URL_DOWNLOAD_LINK);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ fullpath: '/nas/film.mkv' });
      req.flush({ data: { url: '/api/files_api/download?token=abc' } });

      await expect(result).resolves.toBe('/api/files_api/download?token=abc');
    });

    it('should show the errors', async () => {
      const handleError = jest.spyOn(notificationService, 'handleError').mockImplementation();
      const result = service.getDownloadUrl('/nas/film.mkv');
      httpMock.expectOne(service.API_URL_DOWNLOAD_LINK).flush(null, { status: 404, statusText: 'Not Found' });

      await expect(result).rejects.toMatchObject({ status: 404 });
      expect(handleError).toHaveBeenCalledTimes(1);
    });
  });

  describe('calculateTrgPath', () => {
    it('should should transform movie name', function () {
      expect(service.calculateTrgPath('Test.title.2010.BdRip MULTI-VOSTFR.mkv', 'downloaded/toto/Test.title.2010.BdRip MULTI-VOSTFR.mkv')).toEqual({
        sourcePath: 'Test.title.2010.BdRip MULTI-VOSTFR.mkv',
        sourceFullPath: 'downloaded/toto/Test.title.2010.BdRip MULTI-VOSTFR.mkv',
        targetPath: 'Test title (2010).mkv',
        targetType: 0,
      });
    });
    it('should should transform series name', function () {
      expect(service.calculateTrgPath('A series.s5e3-An.episode.mkv', 'downloaded/toto/A series.s5e3-An.episode.mkv')).toEqual({
        sourcePath: 'A series.s5e3-An.episode.mkv',
        sourceFullPath: 'downloaded/toto/A series.s5e3-An.episode.mkv',
        targetPath: 'A series/Season 5/A series S05E03 An episode.mkv',
        targetType: 1,
      });
      expect(service.calculateTrgPath('A series.s5e3.mkv', 'downloaded/toto/A series.s5e3.mkv')).toEqual({
        sourcePath: 'A series.s5e3.mkv',
        sourceFullPath: 'downloaded/toto/A series.s5e3.mkv',
        targetPath: 'A series/Season 5/A series S05E03.mkv',
        targetType: 1,
      });
      expect(service.calculateTrgPath('A series 5x3.mkv', 'downloaded/toto/A series 5x3.mkv')).toEqual({
        sourcePath: 'A series 5x3.mkv',
        sourceFullPath: 'downloaded/toto/A series 5x3.mkv',
        targetPath: 'A series/Season 5/A series S05E03.mkv',
        targetType: 1,
      });
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    httpMock.verify();
    jest.clearAllTimers();
  });
});
