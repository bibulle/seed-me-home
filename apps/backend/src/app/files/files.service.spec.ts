import { ConfigService } from '@nestjs/config';
import { FileMove, MoveType, ProgressionType } from '@seed-me-home/models';
import { ProgressionService } from '@seed-me-home/progression';
import { getDiskUsage } from '../utils/disk.utils';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import * as mv from 'mv';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { FilesService } from './files.service';

jest.mock('../utils/disk.utils', () => ({ getDiskUsage: jest.fn() }));
jest.mock('mv', () => jest.fn());

describe('FilesService', () => {
  const checkDisk = getDiskUsage as unknown as jest.Mock;
  const mvMock = mv as unknown as jest.Mock;
  let root: string;
  let service: FilesService;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'files-')));
    ['nas', 'nas/movies', 'nas/series', 'downloaded'].forEach((d) => mkdirSync(join(root, d)));
    writeFileSync(join(root, 'downloaded', 'a.mkv'), 'a');
    const config = {
      PATH_NAS: join(root, 'nas'),
      PATH_DOWNLOAD: join(root, 'downloaded'),
      PATH_PROGRESS: join(root, 'progress'),
      PATH_MOVIES: 'movies',
      PATH_SERIES: 'series',
    };
    service = new FilesService(new ConfigService(config), new ProgressionService());
    jest.spyOn(service.logger, 'error').mockImplementation();
    checkDisk.mockReset();
    mvMock.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  describe('getStatus', () => {
    it.each([
      ['both disks', [], { free_disk_space_local: 10, total_disk_space_local: 20, free_disk_space_nas: 10, total_disk_space_nas: 20 }],
      ['no NAS', ['nas'], { free_disk_space_local: 10, total_disk_space_local: 20 }],
      ['no local disk', ['local'], { free_disk_space_nas: 10, total_disk_space_nas: 20 }],
    ])('should give what is known with %s', async (_name, missing, expected) => {
      checkDisk.mockImplementation(async (path) => {
        if (missing.includes(path === join(root, 'nas') ? 'nas' : 'local')) {
          throw new Error('not found');
        }
        return { free: 10, total: 20 };
      });
      await expect(service.getStatus()).resolves.toEqual(expected);
    });
  });

  describe('getFilesLocal', () => {
    it('should show a file being downloaded with its real name and progression', async () => {
      const progression = new ProgressionService();
      progression.init(join(root, 'progress'), '/torrents', join(root, 'downloaded'));
      progression.setProgression(ProgressionType.TORRENT, 'b.mkv', 40, 100, undefined);
      writeFileSync(join(root, 'downloaded', 'b.mkv.part'), 'b');
      writeFileSync(join(root, 'downloaded', 'unknown.part'), 'c');

      const { children } = await service.getFilesLocal();
      expect(children.map((c) => [c.path, basename(c.fullpath), c.downloaded, c.size])).toEqual([
        ['a.mkv', 'a.mkv', 1, 1],
        ['b.mkv', 'b.mkv.part', 40, 100],
        ['unknown.part', 'unknown.part', 1, 1],
      ]);
    });

    it('should ignore a file which disappears', async () => {
      symlinkSync(join(root, 'missing'), join(root, 'downloaded', 'gone.mkv'));
      expect((await service.getFilesLocal()).children.map((c) => c.path)).toEqual(['a.mkv']);
    });
  });

  describe('moveFile', () => {
    const fileMove = (): FileMove => ({ sourcePath: 'a.mkv', sourceFullPath: join(root, 'downloaded', 'a.mkv'), targetPath: 'a.mkv', targetType: MoveType.movies });
    /** Start a move which is still running when the backend answers */
    const startLongMove = async () => {
      jest.useFakeTimers({ doNotFake: ['performance', 'nextTick', 'setImmediate'] });
      let end: (err?: Error) => void;
      mvMock.mockImplementation((_source, _target, _options, callback) => (end = callback));
      const answer = service.moveFile(fileMove());
      await new Promise(setImmediate);
      jest.advanceTimersByTime(2000);
      const { id, done } = await answer;
      expect(done).toBe(false);
      expect(service.getMove(id)).toEqual({ id, done: false });
      return { id, end };
    };

    it('should answer at once when the move is quick', async () => {
      mvMock.mockImplementation((_source, _target, _options, callback) => callback());
      await expect(service.moveFile(fileMove())).resolves.toEqual({ id: expect.any(String), done: true });
      expect(mvMock).toHaveBeenCalledWith(join(root, 'downloaded', 'a.mkv'), join(root, 'nas', 'movies', 'a.mkv'), expect.anything(), expect.anything());
    });

    it('should reuse an existing directory, whatever its case and its name', async () => {
      mvMock.mockImplementation((_source, _target, _options, callback) => callback());
      mkdirSync(join(root, 'nas', 'series', "a$$ap $' show"));
      await service.moveFile({ ...fileMove(), targetPath: "A$$ap $' Show/Season 1/a.mkv", targetType: MoveType.series });
      expect(mvMock.mock.calls[0][1]).toBe(join(root, 'nas', 'series', "a$$ap $' show", 'Season 1', 'a.mkv'));
    });

    it('should report an immediate error without giving the paths', async () => {
      mvMock.mockImplementation((_source, _target, _options, callback) => callback(new Error(`EACCES ${root}`)));
      await expect(service.moveFile(fileMove())).rejects.toMatchObject({ status: 500, message: 'File cannot be moved' });
    });

    it('should tell when a long move is done', async () => {
      const { id, end } = await startLongMove();
      end();
      await Promise.resolve();
      expect(service.getMove(id)).toEqual({ id, done: true });
    });

    it('should report the error of a long move', async () => {
      const { id, end } = await startLongMove();
      end(new Error('no space left'));
      await Promise.resolve();
      expect(() => service.getMove(id)).toThrow('File cannot be moved');
    });

    it('should not know the other moves', () => {
      expect(() => service.getMove('unknown')).toThrow('Move not found');
    });

    it('should not replace a directory of the NAS', async () => {
      mkdirSync(join(root, 'downloaded', 'Show'));
      mkdirSync(join(root, 'nas', 'series', 'Show'));
      const move = { sourcePath: 'Show', sourceFullPath: join(root, 'downloaded', 'Show'), targetPath: 'Show', targetType: MoveType.series };

      await expect(service.moveFile(move)).rejects.toMatchObject({ status: 409 });
      expect(mvMock).not.toHaveBeenCalled();
      expect(existsSync(join(root, 'nas', 'series', 'Show'))).toBe(true);
    });
  });
});
