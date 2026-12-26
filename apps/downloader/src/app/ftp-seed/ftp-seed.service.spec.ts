import { ConfigService } from '@nestjs/config';
import { ProgressionType } from '@seed-me-home/models';
import { ProgressionService } from '@seed-me-home/progression';
import { EventEmitter } from 'events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FtpSeedService } from './ftp-seed.service';

/** ssh2 client of the tests: the transfers wait until the test ends them */
class ClientMock extends EventEmitter {
  static all: ClientMock[] = [];
  config: unknown;
  source: string;
  target: string;
  step: (transferred: number, chunk: number, total: number) => void;
  done: (err?: Error) => void;

  connect(config) {
    ClientMock.all.push(this);
    this.config = config;
    this.emit('ready');
  }
  sftp(callback) {
    callback(null, {
      fastGet: (source, target, options, done) => Object.assign(this, { source, target, step: options.step, done }),
    });
  }
  end = jest.fn(() => this.emit('end'));
}
jest.mock('ssh2', () => ({
  get Client() {
    return ClientMock;
  },
}));

describe('FtpSeedService', () => {
  let root: string;
  let progression: ProgressionService;
  let service: FtpSeedService;

  const create = (env = {}) => {
    const config = {
      SEEDBOX_MODE: 'https',
      SEEDBOX_FTP_HOST: 'host',
      SEEDBOX_FTP_PORT: 22,
      SEEDBOX_FTP_USER: 'user',
      SEEDBOX_FTP_PASS: 'pass',
      SEEDBOX_FTP_PATH: '/torrents',
      PATH_DOWNLOAD: join(root, 'downloaded'),
      PATH_PROGRESS: join(root, 'progress'),
      ...env,
    };
    const created = new FtpSeedService(new ConfigService(config), progression);
    (['log', 'debug', 'warn', 'error'] as const).forEach((level) => jest.spyOn(created.logger, level).mockImplementation());
    return created;
  };
  const add = (name: string, value = 0) => progression.setProgression(ProgressionType.TORRENT, name, value, 100, undefined);
  const flush = () => new Promise(setImmediate);
  const sources = () => ClientMock.all.map((c) => c.source);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ftp-seed-'));
    ClientMock.all = [];
    Object.assign(FtpSeedService, { downloadWaitingList: [], downloadCurrentList: [] });
    progression = new ProgressionService();
    service = create();
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('should download a file and follow its progression', async () => {
    add('dir/file.mkv');
    service.intervalJob();

    const [client] = ClientMock.all;
    expect(client.config).toEqual({ host: 'host', port: 22, username: 'user', password: 'pass' });
    expect(client.source).toBe('/torrents/dir/file.mkv');
    expect(client.target).toBe(join(root, 'downloaded', 'dir', 'file.mkv'));
    expect(existsSync(join(root, 'downloaded', 'dir'))).toBe(true);

    client.step(40, 40, 100);
    expect(progression.getProgressionFromPath('dir/file.mkv')).toMatchObject({ value: 40, progress: 40, downloadStarted: expect.any(Date) });

    client.step(100, 60, 100);
    client.done();
    await flush();
    service.intervalJob();
    expect(ClientMock.all).toHaveLength(1);
  });

  it('should download 4 files at a time, starting with the most advanced', async () => {
    ['a', 'b', 'c', 'd'].forEach((f) => add(f));
    add('z', 50);

    service.intervalJob();
    service.intervalJob();
    expect(sources()).toEqual(['/torrents/z', '/torrents/a', '/torrents/b', '/torrents/c']);

    ClientMock.all[0].step(100, 50, 100);
    ClientMock.all[0].done();
    await flush();
    service.intervalJob();
    expect(sources().slice(4)).toEqual(['/torrents/d']);
  });

  it('should ignore the files which are done, refused or not on the seedbox', () => {
    add('done', 100);
    progression.switchShouldDownload(ProgressionType.TORRENT, 'refused', 100, false);
    // left by the direct downloads, removed in 2.1.0
    writeFileSync(join(root, 'progress', 'old.progress'), JSON.stringify({ type: 'direct', url: 'https://example.com/abc', value: 0, progress: 0, shouldDownload: true }));

    service.intervalJob();
    expect(ClientMock.all).toEqual([]);
  });

  it('should stop the transfer and start the next one when the user changes their mind', async () => {
    ['a', 'b', 'c', 'd', 'e'].forEach((f) => add(f));
    service.intervalJob();
    const [client] = ClientMock.all;
    client.step(40, 40, 100);

    progression.switchShouldDownload(ProgressionType.TORRENT, 'a', 100, false);
    client.step(50, 10, 100);
    expect(client.end).toHaveBeenCalledTimes(1);
    expect(progression.getProgressionFromPath('a')).toMatchObject({ value: 0, shouldDownload: false });

    await flush();
    service.intervalJob();
    expect(sources().slice(4)).toEqual(['/torrents/e']);
  });

  it('should ignore the end of a stopped transfer', () => {
    add('file');
    service.intervalJob();
    const [client] = ClientMock.all;
    progression.switchShouldDownload(ProgressionType.TORRENT, 'file', 100, false);
    client.step(50, 50, 100);

    // the user wants the file again, while the last chunks of the stopped transfer arrive
    progression.switchShouldDownload(ProgressionType.TORRENT, 'file', 100, true);
    client.step(60, 10, 100);
    client.done(new Error('closed'));

    expect(client.end).toHaveBeenCalledTimes(1);
    expect(progression.getProgressionFromPath('file')).toMatchObject({ value: 0, shouldDownload: true });
    expect(service.logger.error).not.toHaveBeenCalled();
  });

  it('should close the connection after a failed transfer', () => {
    add('file');
    service.intervalJob();
    ClientMock.all[0].done(new Error('No such file'));
    expect(ClientMock.all[0].end).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['transfer', (client: ClientMock) => client.done(new Error('No such file'))],
    ['connection', (client: ClientMock) => client.emit('error', new Error('refused'))],
  ])('should try again after a %s error', async (_name, fail) => {
    add('file');
    service.intervalJob();
    fail(ClientMock.all[0]);
    await flush();

    service.intervalJob();
    expect(sources()).toEqual(['/torrents/file', '/torrents/file']);
  });

  it.each([
    ['without seedbox', { SEEDBOX_MODE: undefined }],
    ['when the downloads are disabled', { SEEDBOX_FTP_DISABLED: 'true' }],
  ])('should not connect %s', (_name, env) => {
    service = create(env);
    add('file');
    service.intervalJob();
    expect(ClientMock.all).toEqual([]);
  });
});
