import { HttpRequest } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { NGXLoggerServerService } from 'ngx-logger';
import { UserService } from '../../user/user.service';

/**
 * ngx-logger bypasses the http interceptors, so the token must be added here
 */
@Injectable()
export class LoggerServerService extends NGXLoggerServerService {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected override alterHttpRequest(httpRequest: HttpRequest<any>): HttpRequest<any> {
    const token = UserService.tokenGetter();
    return token ? httpRequest.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : httpRequest;
  }
}
