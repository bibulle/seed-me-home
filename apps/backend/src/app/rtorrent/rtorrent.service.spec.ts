import { ConfigService } from '@nestjs/config';
import { ProgressionType } from '@seed-me-home/models';
import { ProgressionService } from '@seed-me-home/progression';
import { getDiskUsage } from '../utils/disk.utils';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { RtorrentController } from './rtorrent.controller';
import { RtorrentService } from './rtorrent.service';

jest.mock('../utils/disk.utils', () => ({ getDiskUsage: jest.fn() }));

const file = (name: string, completed_chunks: string) => ({ fullpath: `/home/me/torrents/${name}`, path: name, size: 1000, chunks: '10', completed_chunks });
const error = { faultCode: -1, faultString: 'Error found.' };

/** Keeps the state of the torrents, as rtorrent does */
class RtorrentMock {
  failing: string;
  calls: string[] = [];
  torrents = [
    { hash: 'A', name: 'a', active: true, bitfield: 'FF', files: [file('a1', '10'), file('a2', '5')] },
    { hash: 'B', name: 'b', active: true, bitfield: 'FF', files: [file('b1', '10')] },
  ];

  private _answer(name: string, callback: (err, data?) => void, data?: () => unknown) {
    this.calls.push(name);
    return this.failing === name ? callback(error) : callback(null, data?.());
  }
  private _setActive([hash]: string[], active: boolean) {
    this.torrents.find((t) => t.hash === hash).active = active;
  }

  getGlobals = (cb) => this._answer('getGlobals', cb, () => ({ up_rate: '1', down_rate: '2', up_total: '3', down_total: '4', bind: '0.0.0.0' }));
  getAll = (cb) =>
    this._answer('getAll', cb, () => ({
      up_rate: '1',
      down_rate: '2',
      up_total: '3',
      down_total: '4',
      free_disk_space: 5,
      bind: '0.0.0.0',
      torrents: this.torrents.map((t) => ({ ...t, files: t.files.map((f) => ({ ...f })) })),
    }));
  getTorrentFiles = (hash, cb) => this._answer('getTorrentFiles', cb, () => this.torrents.find((t) => t.hash === hash).files);
  pause = (hashes, cb) => this._answer('pause', cb, () => this._setActive(hashes, false));
  stop = (hashes, cb) => this._answer('stop', cb, () => this._setActive(hashes, false));
  start = (hashes, cb) => this._answer('start', cb, () => this._setActive(hashes, true));
  removeAndErase = (hashes, cb) => this._answer('removeAndErase', cb, () => (this.torrents = this.torrents.filter((t) => t.hash !== hashes[0])));
}

describe('RtorrentService', () => {
  const checkDisk = getDiskUsage as unknown as jest.Mock;
  let root: string;
  let progression: ProgressionService;
  let rtorrent: RtorrentMock;
  let service: RtorrentService;
  let controller: RtorrentController;

  const create = (mode?: string) => {
    const config = { SEEDBOX_MODE: mode, PATH_PROGRESS: join(root, 'progress'), SEEDBOX_FTP_PATH: '/torrents', PATH_DOWNLOAD: '/downloaded' };
    const created = new RtorrentService(new ConfigService(config), progression);
    created.forceRtorrentForMocking(rtorrent);
    jest.spyOn(created.logger, 'error').mockImplementation();
    return created;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'rtorrent-'));
    progression = new ProgressionService();
    rtorrent = new RtorrentMock();
    checkDisk.mockReset().mockResolvedValue({ available: 10, free: 20, total: 30 });
    service = create('https');
    controller = new RtorrentController(service);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  describe('status', () => {
    const status = { up_rate: '1', down_rate: '2', up_total: '3', down_total: '4', free_disk_space: 5 };

    it('should merge the seedbox status and the local disk', async () => {
      await expect(controller.getStatus()).resolves.toEqual({ ...status, free_disk_space_local: 20 });
    });

    it('should still answer if the local disk cannot be read', async () => {
      checkDisk.mockRejectedValue(new Error('no disk'));
      await expect(controller.getStatus()).resolves.toEqual(status);
    });

    it('should fail if the seedbox does not answer', async () => {
      rtorrent.failing = 'getAll';
      await expect(controller.getStatus()).rejects.toEqual(error);
    });

    it('should only keep the useful globals', () => {
      const callback = jest.fn();
      service.getGlobals(callback);
      expect(callback).toHaveBeenCalledWith(null, { up_rate: '1', down_rate: '2', up_total: '3', down_total: '4' });
    });
  });

  describe('torrents', () => {
    it('should start following the complete files only', async () => {
      const torrents = await controller.getTorrents();

      expect(torrents.map((t) => t.hash)).toEqual(['A', 'B']);
      expect(torrents[0]).not.toHaveProperty('bitfield');
      expect(torrents[0]).toMatchObject({ downloaded: 0, shouldDownload: false });
      expect(progression.getAll().sort()).toEqual(['a1.progress', 'b1.progress']);
    });

    it('should add the progression of the files to their torrent', async () => {
      const first = new Date(1000);
      progression.setProgression(ProgressionType.TORRENT, 'a1', 300, 1000, new Date(2000));
      progression.setProgression(ProgressionType.TORRENT, 'a2', 400, 1000, first);

      const [torrent] = await controller.getTorrents();

      expect(torrent).toMatchObject({ downloaded: 700, shouldDownload: true, downloadStarted: first });
      expect(torrent.files.map((f) => f.downloaded)).toEqual([300, 400]);
    });

    it('should pause, start then remove a torrent', async () => {
      const active = (torrents) => torrents.map((t) => [t.hash, t.active]);

      expect(active(await controller.pauseTorrent('A'))).toEqual([
        ['A', false],
        ['B', true],
      ]);
      expect(active(await controller.startTorrent('A'))).toEqual([
        ['A', true],
        ['B', true],
      ]);
      expect(rtorrent.calls).toEqual(['pause', 'getAll', 'stop', 'start', 'getAll']);
      expect(active(await controller.removeTorrent('A'))).toEqual([['B', true]]);
    });

    it.each([
      ['true', true],
      ['false', false],
      ['not a boolean', false],
    ])('shouldDownload/%s should set every file of the torrent to %s', async (param, expected) => {
      await controller.getTorrents();
      progression.switchShouldDownload(ProgressionType.TORRENT, 'a1', 1000, !expected);

      const [a, b] = await controller.switchShouldDownload('A', param);

      expect(a.files.map((f) => f.shouldDownload)).toEqual([expected, expected]);
      expect(b.files.map((f) => f.shouldDownload)).toEqual([true]);
    });

    it.each([
      ['pause', () => service.pauseTorrent('A')],
      ['getAll', () => service.pauseTorrent('A')],
      ['stop', () => service.startTorrent('A')],
      ['start', () => service.startTorrent('A')],
      ['getAll', () => service.startTorrent('A')],
      ['removeAndErase', () => service.removeTorrent('A')],
      ['getAll', () => service.removeTorrent('A')],
      ['getTorrentFiles', () => service.switchShouldDownload('A', true)],
      ['getAll', () => service.switchShouldDownload('A', true)],
      ['getAll', () => service.getTorrents()],
    ])('should report an error of rtorrent on %s', async (failing, action) => {
      rtorrent.failing = failing;
      await expect(action()).rejects.toEqual(error);
    });
  });

  describe('without seedbox', () => {
    beforeEach(() => (service = create()));

    it('should not call rtorrent', async () => {
      await expect(service.getStatus()).resolves.toBeUndefined();
      await expect(service.getTorrents()).resolves.toEqual([]);
      service.intervalJob_RtorrentService();
      expect(rtorrent.calls).toEqual([]);
    });
  });

  it('the periodic job should log the errors', async () => {
    rtorrent.failing = 'getAll';
    service.intervalJob_RtorrentService();
    await new Promise(setImmediate);
    expect(service.logger.error).toHaveBeenCalledWith(error);
  });
});
