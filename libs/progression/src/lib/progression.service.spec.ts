import { ProgressionType } from '@seed-me-home/models';
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ProgressionService } from './progression.service';

describe('ProgressionService', () => {
  const GB = 1024 * 1024 * 1024;
  let service: ProgressionService;
  let root: string;
  let progress: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'progression-'));
    progress = join(root, 'progress');
    service = new ProgressionService();
    service.init(progress, '/seedbox/torrents', '/downloaded');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('should create the progression directory', () => {
    expect(existsSync(progress)).toBe(true);
    expect(service.getAll()).toEqual([]);
  });

  it('should save and read a torrent progression', () => {
    const started = new Date(1000);
    service.setProgression(ProgressionType.TORRENT, 'dir/file.mkv', 25, 200, started);

    expect(service.getProgressionFromPath('dir/file.mkv')).toEqual({
      type: ProgressionType.TORRENT,
      fullPath: 'dir/file.mkv',
      value: 25,
      size: 200,
      progress: 13,
      shouldDownload: true,
      downloadStarted: started,
    });
  });

  it('should find the same progression from the seedbox, local and progression file names', () => {
    service.setProgression(ProgressionType.TORRENT, '/home/me/seedbox/torrents/dir/file.mkv', 25, 100, undefined);

    expect(service.getProgressionFromPath('/mnt/downloaded/dir/file.mkv').value).toBe(25);
    expect(service.getProgressionFromPath('dir/file.mkv').value).toBe(25);
    expect(service.getAll()).toEqual(['dir_file.mkv.progress']);
    expect(service.getProgressionFromPath(service.getAll()[0]).value).toBe(25);
  });

  it('should save, read and remove an url progression', () => {
    const url = new URL('https://example.com/abc');
    service.setProgression(ProgressionType.DIRECT, url.toString(), 0, undefined, undefined, 'film.mkv');

    expect(service.getProgressionFromUrl(url)).toMatchObject({ type: ProgressionType.DIRECT, url: url.toString(), name: 'film.mkv', shouldDownload: true });

    // the name is kept by the next updates
    service.setProgression(ProgressionType.DIRECT, url.toString(), 10, 100, undefined);
    expect(service.getProgressionFromUrl(url)).toMatchObject({ name: 'film.mkv', progress: 10 });

    service.removeProgressionFromUrl(url);
    expect(service.getProgressionFromUrl(url)).toBeNull();
  });

  it.each([
    [5 * GB - 1, true],
    [5 * GB, false],
  ])('a new file of %d bytes should be downloaded automatically: %s', (size, expected) => {
    service.setProgression(ProgressionType.TORRENT, 'file.mkv', 0, size, undefined);
    expect(service.getProgressionFromPath('file.mkv').shouldDownload).toBe(expected);
  });

  it('should keep the choice of the user when the progression changes', () => {
    service.switchShouldDownload(ProgressionType.TORRENT, 'big.mkv', 6 * GB, true);
    service.setProgression(ProgressionType.TORRENT, 'big.mkv', GB, 6 * GB, undefined);
    expect(service.getProgressionFromPath('big.mkv')).toMatchObject({ shouldDownload: true, value: GB });

    service.switchShouldDownload(ProgressionType.TORRENT, 'big.mkv', 6 * GB, false);
    expect(service.getProgressionFromPath('big.mkv')).toMatchObject({ shouldDownload: false, value: GB });
  });

  it('should return null when the progression is missing or unreadable', () => {
    writeFileSync(join(progress, 'broken.progress'), '{ broken');

    expect(service.getProgressionFromPath('missing')).toBeNull();
    expect(service.getProgressionFromPath('broken')).toBeNull();
  });

  it('should only clear the files which are no longer useful', () => {
    const old = new Date(Date.now() - 48 * 3600 * 1000);
    const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
    ['old', 'useful', 'recent'].forEach((f) => service.setProgression(ProgressionType.TORRENT, f, 100, 100, undefined));
    ['old', 'useful'].forEach((f) => utimesSync(join(progress, `${f}.progress`), old, old));

    service.tellProgressionUseful('useful');
    service.tellProgressionUseful('unknown');
    service.clearOldDoneFiles(yesterday);

    expect(readdirSync(progress).sort()).toEqual(['recent.progress', 'useful.progress']);
    expect(service.getProgressionFromPath('useful').value).toBe(100);
  });
});
