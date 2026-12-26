import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '@seed-me-home/models';
import { decode } from 'jsonwebtoken';
import { AuthenticationService, Provider } from './authentication.service';

const VALID = {
  AUTHENT_JWT_SECRET: 'a-private-secret-only-used-by-the-tests',
  USERS_AUTHORIZED: 'Admin@example.com, user@example.com,1234567890',
  USERS_ADMIN: 'admin@example.com',
};

const create = (config: Record<string, string> = {}) => new AuthenticationService({ get: (key: string) => ({ ...VALID, ...config }[key]) } as unknown as ConfigService);
const profile = (json: Record<string, unknown>) => ({ displayName: json['name'], _json: json });
const login = async (json: Record<string, unknown>) => decode(await create().validateOAuthLogin(profile(json), Provider.GOOGLE)) as User;

describe('AuthenticationService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  it.each([undefined, '', ' ', 'authent_jwt_secret'])('should not start with the secret "%s"', (secret) => {
    expect(() => create({ AUTHENT_JWT_SECRET: secret })).toThrow('AUTHENT_JWT_SECRET');
  });

  it.each([undefined, '', 'Jean Dupont,Marie Durand'])('should not start with the users "%s"', (users) => {
    expect(() => create({ USERS_AUTHORIZED: users })).toThrow('USERS_AUTHORIZED');
  });

  it('should accept a verified email, whatever its case', async () => {
    expect((await login({ sub: '1', email: 'USER@example.com', email_verified: true })).isAdmin).toBe(false);
    expect((await login({ sub: '2', email: 'admin@example.com', email_verified: true })).isAdmin).toBe(true);
  });

  it('should accept a Google account id', async () => {
    expect((await login({ sub: '1234567890' })).providerId).toBe('1234567890');
  });

  it.each([
    { sub: '1', name: 'user@example.com' },
    { sub: '1', name: '', email: '' },
    { sub: '1', email: 'user@example.com', email_verified: false },
    { sub: '1', email: 'user@example.com' },
    { sub: '1', email: 'er@example.com', email_verified: true },
    { sub: '12345' },
    {},
  ])('should refuse %j', async (json) => {
    await expect(login(json)).rejects.toThrow('not authorized');
  });

  it('should still accept the user when its token is refreshed', async () => {
    const user = await login({ sub: '2', email: 'admin@example.com', email_verified: true });
    expect(user.email).toBe('admin@example.com');
    expect(user.email_verified).toBe(true);
  });
});
