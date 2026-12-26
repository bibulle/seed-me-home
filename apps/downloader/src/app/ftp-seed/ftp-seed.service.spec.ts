import { ConfigService } from '@nestjs/config';
import { ProgressionType } from '@seed-me-home/models';
import { ProgressionService } from '@seed-me-home/progression';
import { EventEmitter } from 'events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FtpSeedService } from './ftp-seed.service';

const BLOCK = 32 * 1024;
const content = Buffer.from(Array.from({ length: 10 * BLOCK }, (_, i) => (i + Math.floor(i / BLOCK)) % 251));

/** ssh2 client of the tests: the blocks are only sent when the test asks for it */
class ClientMock extends EventEmitter {
  static all: ClientMock[] = [];
  static openError: Error;
  static modified = 0;
  config: unknown;
  source: string;
  positions: number[] = [];
  private reads: ((err?: Error) => void)[] = [];

  connect(config) {
    ClientMock.all.push(this);
    this.config = config;
    this.emit('ready');
  }
  sftp(callback) {
    callback(null, {
      open: (source, _flags, done) => {
        this.source = source;
        done(ClientMock.openError, Buffer.from('handle'));
      },
      fstat: (_handle, done) => done(null, { size: content.length, mtime: ClientMock.modified }),
      read: (_handle, buffer, offset, length, position, done) => {
        this.positions.push(position);
        this.reads.push((err) => (err ? done(err) : done(null, content.copy(buffer, offset, position, position + length))));
      },
    });
  }
  /** Answer to the first requests */
  async send(blocks: number, err?: Error) {
    await until(() => this.reads.length >= blocks);
    this.reads.splice(0, blocks).forEach((read) => read(err));
  }
  end = jest.fn();
}
const until = async (condition: () => boolean) => {
  for (let i = 0; i < 200 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(condition()).toBe(true);
};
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
  const get = (name: string) => progression.getProgressionFromPath(name);
  const local = (name: string) => join(root, 'downloaded', name);
  const partSize = (name: string) => (existsSync(local(name + '.part')) ? statSync(local(name + '.part')).size : -1);
  const current = () => FtpSeedService['downloadCurrentList'];
  /** Start the downloads and wait for the first connection to be ready to send */
  const start = async () => {
    service.intervalJob();
    await until(() => ClientMock.all.every((c) => c.positions.length > 0));
    return ClientMock.all[ClientMock.all.length - 1];
  };
  const sources = () => ClientMock.all.map((c) => c.source);
  const later = (seconds: number) => {
    const now = Date.now();
    return jest.spyOn(Date, 'now').mockReturnValue(now + seconds * 1000);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ftp-seed-'));
    Object.assign(ClientMock, { all: [], openError: undefined, modified: 0 });
    Object.assign(FtpSeedService, { downloadWaitingList: [], downloadCurrentList: [] });
    progression = new ProgressionService();
    service = create();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    // end the transfers which are still waiting
    ClientMock.all.forEach((c) => c.emit('close'));
    rmSync(root, { recursive: true, force: true });
  });

  it('should download a file and follow its progression', async () => {
    add('dir/file.mkv');
    const client = await start();
    expect(client.config).toEqual({ host: 'host', port: 22, username: 'user', password: 'pass' });
    expect(client.source).toBe('/torrents/dir/file.mkv');

    await client.send(4);
    await until(() => partSize('dir/file.mkv') === 4 * BLOCK);
    expect(existsSync(local('dir/file.mkv'))).toBe(false);
    expect(get('dir/file.mkv')).toMatchObject({ progress: 10, downloadStarted: expect.any(Date) });

    await client.send(6);
    await until(() => current().length === 0);
    expect(readFileSync(local('dir/file.mkv')).equals(content)).toBe(true);
    expect(partSize('dir/file.mkv')).toBe(-1);
    expect(get('dir/file.mkv')).toMatchObject({ value: content.length, progress: 100 });
    expect(client.end).toHaveBeenCalled();

    service.intervalJob();
    expect(ClientMock.all).toHaveLength(1);
  });

  it('should save the progression once per second, not for each block', async () => {
    add('file');
    const client = await start();
    const save = jest.spyOn(progression, 'setProgression');
    const clock = later(0);
    await client.send(5);
    // the time is read for each block, and once more to save
    await until(() => clock.mock.calls.length >= 6);
    expect(save).toHaveBeenCalledTimes(1);

    later(1);
    await client.send(1);
    await until(() => get('file').progress === 60);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('should resume an interrupted transfer', async () => {
    add('file');
    const client = await start();
    await client.send(3);
    await until(() => partSize('file') === 3 * BLOCK);
    client.emit('close');
    await until(() => current().length === 0);

    const second = await start();
    expect(second.positions[0]).toBe(3 * BLOCK);
    await second.send(7);
    await until(() => current().length === 0);
    expect(readFileSync(local('file')).equals(content)).toBe(true);
  });

  it('should start again when the file has changed on the seedbox', async () => {
    mkdirSync(join(root, 'downloaded'));
    writeFileSync(local('file.part'), 'old content');
    ClientMock.modified = Date.now() / 1000 + 3600;
    add('file');

    const client = await start();
    expect(client.positions[0]).toBe(0);
    await client.send(10);
    await until(() => current().length === 0);
    expect(readFileSync(local('file')).equals(content)).toBe(true);
  });

  it('should not create again a file removed during its download', async () => {
    add('file');
    const client = await start();
    rmSync(local('file.part'));
    await client.send(10);
    await until(() => current().length === 0);
    expect(existsSync(local('file'))).toBe(false);
    expect(get('file').progress).toBe(100);
  });

  it('should download 4 files at a time, starting with the most advanced', async () => {
    ['a', 'b', 'c', 'd'].forEach((f) => add(f));
    add('z', 50);

    await start();
    service.intervalJob();
    expect(sources()).toEqual(['/torrents/z', '/torrents/a', '/torrents/b', '/torrents/c']);

    await ClientMock.all[0].send(10);
    await until(() => current().length === 3);
    await start();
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
    await start();
    const [client] = ClientMock.all;
    await client.send(4);
    await until(() => partSize('a') === 4 * BLOCK);

    progression.switchShouldDownload(ProgressionType.TORRENT, 'a', 100, false);
    later(1);
    await client.send(1);
    await until(() => current().length === 3);
    expect(client.end).toHaveBeenCalled();
    expect(partSize('a')).toBe(-1);
    expect(get('a')).toMatchObject({ value: 0, shouldDownload: false });

    await start();
    expect(sources().slice(4)).toEqual(['/torrents/e']);
  });

  it('should remove the partial file of a download stopped while waiting', () => {
    mkdirSync(join(root, 'downloaded'));
    writeFileSync(local('file.part'), 'partial');
    progression.switchShouldDownload(ProgressionType.TORRENT, 'file', 100, false);
    service.intervalJob();
    expect(partSize('file')).toBe(-1);
  });

  it.each([
    ['transfer', (client: ClientMock) => client.send(1, new Error('Failure'))],
    ['connection', async (client: ClientMock) => client.emit('error', new Error('refused'))],
  ])('should close the connection and try again after a %s error', async (_name, fail) => {
    add('file');
    await fail(await start());
    await until(() => current().length === 0);
    expect(ClientMock.all[0].end).toHaveBeenCalled();

    await start();
    expect(sources()).toEqual(['/torrents/file', '/torrents/file']);
  });

  it('should tell which file is missing on the seedbox', async () => {
    ClientMock.openError = new Error('No such file');
    add('file');
    service.intervalJob();
    await until(() => current().length === 0);
    expect(ClientMock.all[0].end).toHaveBeenCalled();
    expect(service.logger.error).toHaveBeenCalledWith(new Error('No such file : /torrents/file'));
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
