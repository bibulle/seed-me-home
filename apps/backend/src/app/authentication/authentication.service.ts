import { Injectable, InternalServerErrorException, Logger, UnauthorizedException } from '@nestjs/common';
import { sign } from 'jsonwebtoken';
import { User } from '@seed-me-home/models';
import { ConfigService } from '@nestjs/config';
import { checkJwtSecret, parseUserIds } from './authentication.config';

export enum Provider {
  GOOGLE = 'google',
}

@Injectable()
export class AuthenticationService {
  readonly logger = new Logger(AuthenticationService.name);

  private readonly _authorizedIds: Set<string>;
  private readonly _adminIds: Set<string>;

  constructor(private readonly _configService: ConfigService) {
    // Refuse to start with a missing or unsafe configuration
    checkJwtSecret(this._configService.get('AUTHENT_JWT_SECRET'), this.logger);

    this._authorizedIds = parseUserIds('USERS_AUTHORIZED', this._configService.get('USERS_AUTHORIZED'), this.logger);
    if (this._authorizedIds.size === 0) {
      throw new Error('USERS_AUTHORIZED must contain at least one Google email or Google account id (display names are no longer accepted)');
    }

    this._adminIds = parseUserIds('USERS_ADMIN', this._configService.get('USERS_ADMIN'), this.logger);
    if (this._adminIds.size === 0) {
      this.logger.warn('USERS_ADMIN contains no Google email or account id : nobody will be administrator');
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async validateOAuthLogin(thirdPartyUser: any, provider: Provider): Promise<string> {
    const ids = this._getUserIds(thirdPartyUser);
    if (!ids.some((id) => this._authorizedIds.has(id))) {
      throw new UnauthorizedException('Your are not authorized to use this application (' + thirdPartyUser.displayName + ').');
    }

    try {
      this.logger.debug('validateOAuthLogin "' + thirdPartyUser.displayName + '"');
      // this.logger.debug(thirdPartyUser);
      const user: User = {
        email: thirdPartyUser._json.email,
        email_verified: thirdPartyUser._json.email_verified,
        family_name: thirdPartyUser._json.family_name,
        given_name: thirdPartyUser._json.given_name,
        locale: thirdPartyUser._json.locale,
        name: thirdPartyUser._json.name,
        picture: thirdPartyUser._json.picture,
        provider: provider,
        providerId: thirdPartyUser._json.sub,
        isAdmin: ids.some((id) => this._adminIds.has(id)),
      };

      return sign(user, this._configService.get('AUTHENT_JWT_SECRET'), {
        expiresIn: 3600,
      });
    } catch (err) {
      throw new InternalServerErrorException('validateOAuthLogin', err.message);
    }
  }

  /**
   * Identifiers that can be trusted : the Google account id, and the email if Google has verified it.
   * (The display name can be freely changed by its owner)
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _getUserIds(thirdPartyUser: any): string[] {
    const json = thirdPartyUser?._json ?? {};
    const ids: string[] = [];
    if (json.sub) {
      ids.push(String(json.sub));
    }
    if (json.email && json.email_verified === true) {
      ids.push(String(json.email).toLowerCase());
    }
    return ids;
  }
}
