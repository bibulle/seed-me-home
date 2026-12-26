import { ConfigService } from '@nestjs/config';
import { ProgressionType } from '@seed-me-home/models';
import { ProgressionService } from '@seed-me-home/progression';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Uptobox, UptoboxApi } from 'uptobox-ts';
import { DirectDownloadService } from './direct-download.service';

jest.mock('uptobox-ts', () => ({ Uptobox: { setToken: jest.fn(), downloadFile: jest.fn() }, UptoboxApi: { getFilesInfo: jest.fn() } }));

describe('DirectDownloadService', () => {
  const url = 'https://example.com/abc';
  const getFilesInfo = UptoboxApi.getFilesInfo as jest.Mock;
  const downloadFile = Uptobox.downloadFile as jest.Mock;
  let root: string;
  let progression: ProgressionService;

  const create = (mode?: string) => {
    const config = { DIRECT_DOWNLOAD_MODE: mode, UPTOBOX_TOKEN: 'token', SEEDBOX_FTP_PATH: '/torrents', PATH_DOWNLOAD: join(root, 'downloaded'), PATH_PROGRESS: join(root, 'progress') };
    const service = new DirectDownloadService(new ConfigService(config), progression);
    (['debug', 'warn', 'error'] as const).forEach((level) => jest.spyOn(service.logger, level).mockImplementation());
    progression.setProgression(ProgressionType.DIRECT, url, 0, undefined, undefined);
    return service;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'direct-download-'));
    Object.assign(DirectDownloadService, { downloadWaitingList: [], downloadCurrentList: [] });
    progression = new ProgressionService();
    getFilesInfo.mockReset().mockResolvedValue([{ fileName: 'film.mkv', fileSize: 1000 }]);
    downloadFile.mockReset().mockReturnValue(new Promise(() => undefined));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('should get the name and size of the file, then download it once', async () => {
    const service = create('on');
    await service.intervalJob();
    await service.intervalJob();

    expect(getFilesInfo).toHaveBeenCalledWith('abc');
    expect(progression.getProgressionFromPath(url)).toMatchObject({ name: 'film.mkv', size: 1000 });
    expect(downloadFile.mock.calls).toEqual([[url]]);
  });

  it('should try again after an error', async () => {
    downloadFile.mockRejectedValue(new Error('refused'));
    const service = create('on');
    await service.intervalJob();
    await new Promise(setImmediate);
    await service.intervalJob();

    expect(downloadFile).toHaveBeenCalledTimes(2);
  });

  it('should do nothing when the mode is disabled', async () => {
    await create().intervalJob();
    expect(getFilesInfo).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
  });
});
