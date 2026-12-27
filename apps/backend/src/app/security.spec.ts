import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { sign } from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { AppModule } from './app.module';
import { EnvironmentInterceptor } from './interceptors/environment.interceptor';

const SECRET = 'a-private-secret-only-used-by-the-tests';

describe('API security', () => {
  let app: INestApplication;
  let baseUrl: string;
  let root: string;
  let nas: string;
  const previousEnv = process.env;

  const token = (isAdmin: boolean, secret = SECRET) => sign({ name: 'test', providerId: '1', isAdmin }, secret, { expiresIn: 3600 });
  const call = (method: string, url: string, jwt?: string, body?: unknown) =>
    fetch(baseUrl + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'seed-me-home-')));
    nas = join(root, 'nas');
    ['nas', 'nas/movies', 'nas/series', 'nas-private', 'downloaded', 'progress'].forEach((d) => mkdirSync(join(root, d)));
    writeFileSync(join(nas, 'movies', 'l’été "1".mkv'), 'movie');
    writeFileSync(join(root, 'nas-private', 'private.txt'), 'private');
    writeFileSync(join(root, 'downloaded', 'new.mkv'), 'new');

    process.env = {
      ...previousEnv,
      AUTHENT_JWT_SECRET: SECRET,
      AUTHENT_GOOGLE_CLIENTID: 'id',
      AUTHENT_GOOGLE_CLIENTSECRET: 'secret',
      AUTHENT_GOOGLE_CALLBACKURL: 'http://localhost/callback',
      USERS_AUTHORIZED: 'user@example.com',
      USERS_ADMIN: 'user@example.com',
      PATH_NAS: nas,
      PATH_DOWNLOAD: join(root, 'downloaded'),
      PATH_PROGRESS: join(root, 'progress'),
      PATH_MOVIES: 'movies',
      PATH_SERIES: 'series',
    };
    delete process.env.SEEDBOX_MODE;

    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalInterceptors(new EnvironmentInterceptor(app.get(ConfigService)));
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/`;
  });

  afterEach(async () => {
    await app?.close();
    process.env = previousEnv;
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['GET', 'files_api/status'],
    ['GET', 'files_api/local'],
    ['GET', 'files_api/nas'],
    ['GET', 'files_api/progress'],
    ['POST', 'files_api/remove'],
    ['POST', 'files_api/move'],
    ['GET', 'files_api/move/id'],
    ['POST', 'files_api/download-link'],
    ['GET', 'files_api/download'],
    ['POST', 'logs'],
    ['GET', 'rtorrent/torrents'],
  ])('%s %s should refuse anonymous users and forged tokens', async (method, url) => {
    expect((await call(method, url)).status).toBe(401);
    expect((await call(method, url, token(true, 'another secret'))).status).toBe(401);
  });

  it.each([
    ['GET', 'rtorrent/status'],
    ['GET', 'rtorrent/torrents'],
    ['PUT', 'rtorrent/torrents/hash/pause'],
    ['PUT', 'rtorrent/torrents/hash/start'],
    ['PUT', 'rtorrent/torrents/hash/shouldDownload/true'],
    ['DELETE', 'rtorrent/torrents/hash'],
  ])('%s %s should be for administrators only', async (method, url) => {
    expect((await call(method, url, token(false))).status).toBe(403);
  });

  it('should accept administrators on admin routes', async () => {
    expect((await call('GET', 'rtorrent/torrents', token(true))).status).toBe(200);
  });

  it('should not give details on the public health route', async () => {
    const response = await call('GET', 'health');
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ status: 'ok' });
  });

  it('should download with a link, whatever the file name', async () => {
    const response = await call('POST', 'files_api/download-link', token(false), { fullpath: join(nas, 'movies', 'l’été "1".mkv') });
    const url = (await response.json()).data.url.replace(/^\/api\//, '');

    const download = await call('GET', url);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toBe(`attachment; filename="l__t_ _1_.mkv"; filename*=UTF-8''l%E2%80%99%C3%A9t%C3%A9%20%221%22.mkv`);
    expect(await download.text()).toBe('movie');
  });

  it('should resume a download', async () => {
    const response = await call('POST', 'files_api/download-link', token(false), { fullpath: join(root, 'downloaded', 'new.mkv') });
    const url = `${baseUrl}${(await response.json()).data.url.replace(/^\/api\//, '')}`;

    const whole = await fetch(url);
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    expect(whole.headers.get('content-length')).toBe('3');
    expect(await whole.text()).toBe('new');
    const etag = whole.headers.get('etag');
    expect(etag).toMatch(/^"/);

    const end = await fetch(url, { headers: { Range: 'bytes=1-', 'If-Range': etag } });
    expect(end.status).toBe(206);
    expect(end.headers.get('content-range')).toBe('bytes 1-2/3');
    expect(end.headers.get('content-disposition')).toContain('new.mkv');
    expect(await end.text()).toBe('ew');

    expect((await fetch(url, { headers: { Range: 'bytes=10-' } })).status).toBe(416);

    // the file has changed: start again from the beginning
    writeFileSync(join(root, 'downloaded', 'new.mkv'), 'changed');
    const changed = await fetch(url, { headers: { Range: 'bytes=1-', 'If-Range': etag } });
    expect(changed.status).toBe(200);
    expect(await changed.text()).toBe('changed');

    rmSync(join(root, 'downloaded', 'new.mkv'));
    expect((await fetch(url)).status).toBe(404);
  });

  it('should give the progress of the running downloads only', async () => {
    const save = (name: string, value: number, shouldDownload = true) =>
      writeFileSync(
        join(root, 'progress', `${name}.progress`),
        JSON.stringify({ type: 'torrent', value, size: 100, progress: value, shouldDownload, fullPath: `dir/${name}`, downloadStarted: new Date(0) })
      );
    save('waiting', 0);
    save('running', 40);
    save('stopped', 40, false);
    save('done', 100);
    writeFileSync(join(root, 'progress', 'being-written.progress'), '');

    const response = await call('GET', 'files_api/progress', token(false));
    expect((await response.json()).data).toEqual([{ path: 'dir/running', size: 100, downloaded: 40, downloadStarted: '1970-01-01T00:00:00.000Z' }]);
  });

  it('should not mix session tokens and download tokens', async () => {
    expect((await call('GET', `files_api/download?token=${token(true)}`)).status).toBe(401);

    const response = await call('POST', 'files_api/download-link', token(false), { fullpath: join(root, 'downloaded', 'new.mkv') });
    const downloadToken = decodeURIComponent((await response.json()).data.url.split('token=')[1]);
    expect((await call('GET', 'files_api/local', downloadToken)).status).toBe(401);
  });

  it('should refuse expired download links', async () => {
    const expired = sign({ fullPath: join(root, 'downloaded', 'new.mkv') }, `${SECRET}:download`, { expiresIn: -1 });
    expect((await call('GET', `files_api/download?token=${expired}`)).status).toBe(401);
  });

  it('should refuse files outside the directories, and the directories themselves', async () => {
    symlinkSync(join(root, 'nas-private', 'private.txt'), join(nas, 'link.txt'));

    for (const fullpath of [join(root, 'nas-private', 'private.txt'), join(nas, '..', 'nas-private', 'private.txt'), join(nas, 'link.txt'), nas, join(root, 'downloaded')]) {
      expect((await call('POST', 'files_api/remove', token(true), { fullpath })).status).toBe(403);
      expect((await call('POST', 'files_api/download-link', token(true), { fullpath })).status).toBe(403);
    }
    expect(existsSync(join(root, 'nas-private', 'private.txt'))).toBe(true);
    expect(existsSync(nas)).toBe(true);
  });

  it('should not tell if a file exists outside the directories', async () => {
    for (const fullpath of [join(root, 'nas-private', 'private.txt'), join(root, 'nas-private', 'missing.txt')]) {
      expect((await call('POST', 'files_api/download-link', token(true), { fullpath })).status).toBe(403);
      expect((await call('POST', 'files_api/remove', token(true), { fullpath })).status).toBe(403);
      expect((await call('POST', 'files_api/move', token(true), { sourceFullPath: fullpath, targetPath: 'a.mkv', targetType: 0 })).status).toBe(403);
    }
    expect((await call('POST', 'files_api/remove', token(true), { fullpath: join(nas, 'missing.txt') })).status).toBe(404);
    expect((await call('POST', 'files_api/remove', token(true), {})).status).toBe(400);
  });

  it('should still remove a file', async () => {
    expect((await call('POST', 'files_api/remove', token(false), { fullpath: join(root, 'downloaded', 'new.mkv') })).status).toBe(201);
    expect(existsSync(join(root, 'downloaded', 'new.mkv'))).toBe(false);
  });

  it('should only move files into the movies or series directory', async () => {
    const sourceFullPath = join(root, 'downloaded', 'new.mkv');

    for (const targetPath of ['../../escaped.mkv', '../escaped.mkv', '../movies-2/a.mkv', '.']) {
      expect((await call('POST', 'files_api/move', token(true), { sourceFullPath, targetPath, targetType: 0 })).status).toBe(403);
    }
    expect((await call('POST', 'files_api/move', token(true), { sourceFullPath, targetType: 0 })).status).toBe(400);
    expect(existsSync(sourceFullPath)).toBe(true);

    expect((await call('POST', 'files_api/move', token(false), { sourceFullPath, targetPath: 'Show/Season 1/a.mkv', targetType: 1 })).status).toBe(201);
    expect(existsSync(join(nas, 'series', 'Show', 'Season 1', 'a.mkv'))).toBe(true);
  });
});
