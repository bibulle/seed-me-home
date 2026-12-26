import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Only accept authenticated administrators
 */
@Injectable()
export class AdminGuard extends AuthGuard('jwt') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handleRequest(err: any, user: any, info: any, context: ExecutionContext, status?: any) {
    const authenticated = super.handleRequest(err, user, info, context, status);
    if (authenticated.isAdmin !== true) {
      throw new ForbiddenException();
    }
    return authenticated;
  }
}
