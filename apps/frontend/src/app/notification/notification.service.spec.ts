import { TestBed } from '@angular/core/testing';

import { NotificationService } from './notification.service';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { HttpErrorResponse } from '@angular/common/http';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { NGXLogger } from 'ngx-logger';
import { NGXLoggerMock } from 'ngx-logger/testing';
import { DefaultLangChangeEvent, LangChangeEvent, TranslateService, TranslationChangeEvent } from '@ngx-translate/core';
import { EventEmitter } from '@angular/core';
import { of } from 'rxjs';

describe('NotificationService', () => {
  let service: NotificationService;
  let aSnackBar: MatSnackBar;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatSnackBarModule, NoopAnimationsModule],
      providers: [
        { provide: NGXLogger, useClass: NGXLoggerMock },
        { provide: TranslateService, useClass: TranslateServiceStub },
      ],
    });
    aSnackBar = TestBed.inject(MatSnackBar);
    service = TestBed.inject(NotificationService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('error method should console and notify (error)', async () => {
    const _aSnackBarOpen = jest.spyOn(aSnackBar, 'open');
    _aSnackBarOpen.mockImplementationOnce((message, actions, config) => {
      expect(_aSnackBarOpen).toHaveBeenCalledTimes(1);
      expect(message).toEqual('This is a test message');
      expect(config).toBeDefined();
      expect(config.panelClass).toEqual(['error']);

      return aSnackBar.open(message, actions, config);
    });

    service.error('This is a test message');
  });

  it('info method should notify without any error in the logs', async () => {
    const logger = TestBed.inject(NGXLogger);
    const error = jest.spyOn(logger, 'error');
    const info = jest.spyOn(logger, 'info');
    const open = jest.spyOn(aSnackBar, 'open').mockImplementation();

    service.info('a message | translate');
    await Promise.resolve();

    expect(info).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe('[this is a fake translation of a message]');
    expect(open.mock.calls[0][2].panelClass).toEqual(['info']);
  });

  it('error method should translate if needed', async () => {
    const _aSnackBarOpen = jest.spyOn(aSnackBar, 'open');
    _aSnackBarOpen.mockImplementationOnce((message, actions, config) => {
      expect(_aSnackBarOpen).toHaveBeenCalledTimes(1);
      expect(message).toEqual('[this is a fake translation of This is a test message]');
      expect(config).toBeDefined();
      expect(config.panelClass).toEqual(['error']);

      return aSnackBar.open(message, actions, config);
    });

    service.error('This is a test message | translate');
  });

  it('error method should add args if needed', async () => {
    const _aSnackBarOpen = jest.spyOn(aSnackBar, 'open');
    _aSnackBarOpen.mockImplementationOnce((message, actions, config) => {
      expect(_aSnackBarOpen).toHaveBeenCalledTimes(1);
      expect(message).toEqual('This is a test message - {"1":1} - ["two","three"]');
      expect(config).toBeDefined();
      expect(config.panelClass).toEqual(['error']);

      return aSnackBar.open(message, actions, config);
    });

    service.error('This is a test message', { 1: 1 }, ['two', 'three']);
  });

  it('handleError should manage HttpErrorResponse containing ErrorEvent and error message', async () => {
    const errorEvent = new HttpErrorResponse({
      error: new ErrorEvent('HTTP_ERROR', {
        error: new Error('Http error'),
        message: 'Tested http error (ErrorEvent)',
      }),
    });

    const notificationServiceErrorMock = jest.spyOn(service, 'error');
    notificationServiceErrorMock.mockImplementation((mess) => {
      expect(mess).toEqual('Tested http error (ErrorEvent)');
    });

    try {
      service.handleError(errorEvent);
    } catch (e) {
      console.error(e);
    }

    expect(notificationServiceErrorMock).toHaveBeenCalledTimes(1);

    notificationServiceErrorMock.mockClear();
  });

  it('handleError should manage HttpErrorResponse not containing ErrorEvent and error message', async () => {
    const errorEvent = new HttpErrorResponse({
      statusText: 'Tested http error',
    });

    const notificationServiceErrorMock = jest.spyOn(service, 'error');
    notificationServiceErrorMock.mockImplementation((mess) => {
      expect(mess).toEqual('Tested http error | translate');
    });

    try {
      service.handleError(errorEvent);
    } catch (e) {
      console.error(e);
    }

    expect(notificationServiceErrorMock).toHaveBeenCalledTimes(1);

    notificationServiceErrorMock.mockClear();
  });

  it('handleError should manage HttpErrorResponse not containing ErrorEvent with error message', async () => {
    const errorEvent = new HttpErrorResponse({
      statusText: 'Tested http error',
      error: { message: 'Message' },
    });

    const notificationServiceErrorMock = jest.spyOn(service, 'error');
    notificationServiceErrorMock.mockImplementation((mess) => {
      expect(mess).toEqual('Message | translate');
    });

    try {
      service.handleError(errorEvent);
    } catch (e) {
      console.error(e);
    }

    expect(notificationServiceErrorMock).toHaveBeenCalledTimes(1);

    notificationServiceErrorMock.mockClear();
  });
});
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
