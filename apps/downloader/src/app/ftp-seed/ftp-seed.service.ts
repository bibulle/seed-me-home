import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { Progression, ProgressionType } from '@seed-me-home/models';
import { ProgressionService } from '@seed-me-home/progression';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'fs';
import { dirname, join } from 'path';
import type { Client, SFTPWrapper } from 'ssh2';
import { getRemoteFile, openRemoteFile } from './sftp-transfer';

@Injectable()
export class FtpSeedService {
  readonly logger = new Logger(FtpSeedService.name);

  private static downloadWaitingList: Progression[] = [];
  private static downloadCurrentList: string[] = [];
  private static readonly PARALLELED_DOWNLOAD_MAX = 4;
  // in milliseconds
  private static readonly PROGRESSION_EVERY = 1000;

  // Client = require('ssh2');

  private seedEnabled = false;

  private _ftpConfig: {
    host: string;
    port: number;
    username: string;
    password: string;
    //debug: any
  } = null;

  private _pathFtp: string;
  private _pathDownload: string;

  constructor(private _configService: ConfigService, private progressionService: ProgressionService) {
    if (this._configService.get('SEEDBOX_MODE')) {
      this.seedEnabled = true;
    }
    this.progressionService.init(this._configService.get('PATH_PROGRESS'), this._configService.get('SEEDBOX_FTP_PATH'), this._configService.get('PATH_DOWNLOAD'));
  }

  private _initialize() {
    //this.logger.debug('_initialize');
    if (!this._ftpConfig) {
      this._ftpConfig = {
        host: this._configService.get('SEEDBOX_FTP_HOST'),
        port: this._configService.get('SEEDBOX_FTP_PORT'),
        username: this._configService.get('SEEDBOX_FTP_USER'),
        password: this._configService.get('SEEDBOX_FTP_PASS'),
        //debug: (m) => { this.logger.debug(m)}
      };
      this._pathFtp = this._configService.get('SEEDBOX_FTP_PATH');
      this._pathDownload = this._configService.get('PATH_DOWNLOAD');
      this.logger.log('Download to : ' + this._pathDownload);
    }
  }

  @Interval(40 * 1000)
  intervalJob() {
    // this.logger.debug(`FtpSeedService interval ${FtpSeedService.downloadCurrentList.length} ${FtpSeedService.downloadWaitingList.length}`);
    const shouldDownload: Progression[] = [];

    this._initialize();

    if (this.seedEnabled) {
      // read all files
      const files = this.progressionService.getAll();
      files.forEach((file) => {
        const progress = this.progressionService.getProgressionFromPath(file);
        if (!progress) {
          this.logger.warn('Cannot read progression for file : ' + file);
        } else if (progress.type === ProgressionType.TORRENT) {
          if (progress.shouldDownload && progress.progress !== 100) {
            // test if in currentDownload
            if (!FtpSeedService.downloadCurrentList.includes(progress.fullPath)) {
              shouldDownload.push(progress);
            }
          } else if (!progress.shouldDownload && !FtpSeedService.downloadCurrentList.includes(progress.fullPath)) {
            // stopped while it was waiting
            rmSync(this._getPartFile(progress.fullPath), { force: true });
          }
        }
      });

      // sort by progress (already started first) and then by path
      shouldDownload.sort((a, b) => {
        const ret = b.progress - a.progress;
        if (ret !== 0) {
          return ret;
        } else {
          return a.fullPath.localeCompare(b.fullPath);
        }
      });

      FtpSeedService.downloadWaitingList = shouldDownload;

      [...Array(FtpSeedService.PARALLELED_DOWNLOAD_MAX)].map(() => {
        this._startADownload();
      });
    }
    // clean very old done files
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    this.progressionService.clearOldDoneFiles(yesterday);

    return false;
  }

  private _startADownload() {
    if (FtpSeedService.downloadCurrentList.length < FtpSeedService.PARALLELED_DOWNLOAD_MAX && FtpSeedService.downloadWaitingList.length !== 0) {
      const fullpath = FtpSeedService.downloadWaitingList[0].fullPath;

      FtpSeedService.downloadCurrentList.push(fullpath);
      FtpSeedService.downloadWaitingList.shift();

      this._downloadFile(fullpath)
        .then(() => {
          // this.logger.debug('_downloadFile then : ' + fullpath);
          for (let i = 0; i < FtpSeedService.downloadCurrentList.length; i++) {
            if (FtpSeedService.downloadCurrentList[i] === fullpath) {
              FtpSeedService.downloadCurrentList.splice(i, 1);
            }
          }
        })
        .catch((reason) => {
          this.logger.debug('_downloadFile catch : ' + fullpath);
          this.logger.error(reason);

          for (let i = 0; i < FtpSeedService.downloadCurrentList.length; i++) {
            if (FtpSeedService.downloadCurrentList[i] === fullpath) {
              FtpSeedService.downloadCurrentList.splice(i, 1);
            }
          }
        });
    }
  }

  async _downloadFile(fullPath: string): Promise<void> {
    fullPath = this.progressionService.cleanFullFileName(fullPath);
    this._initialize();

    if (('' + this._configService.get('SEEDBOX_FTP_DISABLED')).toUpperCase() === 'TRUE') {
      this.logger.warn('SeedBox downloading disabled ');
      return;
    }

    this.logger.log('Downloading : ' + fullPath);

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Client } = require('ssh2');
    const conn: Client = new Client();

    // The pending requests may never be answered once the connection is lost
    const lost = new Promise<never>((_resolve, reject) => {
      conn.on('error', reject);
      conn.on('close', () => reject(new Error('Connection closed')));
    });
    lost.catch(() => undefined);

    try {
      const sftp = new Promise<SFTPWrapper>((resolve, reject) => {
        conn.on('ready', () => conn.sftp((err, wrapper) => (err ? reject(err) : resolve(wrapper))));
      });
      conn.connect(this._ftpConfig);

      await this._transfer(await Promise.race([sftp, lost]), fullPath, lost);
    } finally {
      conn.end();
    }
  }

  private async _transfer(sftp: SFTPWrapper, fullPath: string, lost: Promise<never>) {
    const fileTrg = join(this._pathDownload, fullPath);
    const filePart = this._getPartFile(fullPath);
    mkdirSync(dirname(fileTrg), { recursive: true });

    const remote = await Promise.race([openRemoteFile(sftp, join(this._pathFtp, fullPath)), lost]);

    // Resume the previous transfer, unless the file has changed since
    let start = 0;
    let downloadStarted = new Date();
    const part = statSync(filePart, { throwIfNoEntry: false });
    if (part && part.size <= remote.size && part.mtimeMs >= remote.modified) {
      start = part.size;
      const previous = this.progressionService.getProgressionFromPath(fullPath);
      if (start && previous?.downloadStarted) {
        // do not count the time without transfer, for the remaining time
        downloadStarted = new Date(Date.now() - Math.max(0, part.mtimeMs - previous.downloadStarted.getTime()));
      }
      this.logger.log(`Resuming at ${start} : ${fullPath}`);
    }

    let lastSave = 0;
    let isLost = false;
    lost.catch(() => (isLost = true));
    const transfer = getRemoteFile(sftp, remote, filePart, start, (received) => {
      if (isLost) {
        return false;
      }
      if (Date.now() - lastSave < FtpSeedService.PROGRESSION_EVERY) {
        return true;
      }
      lastSave = Date.now();

      const progress = this.progressionService.getProgressionFromPath(fullPath);
      if (progress && !progress.shouldDownload) {
        return false;
      }
      // when it cannot be read, it may be being written by the backend
      if (progress) {
        this.progressionService.setProgression(ProgressionType.TORRENT, fullPath, received, remote.size, downloadStarted);
      }
      return true;
    });

    const isComplete = await Promise.race([transfer, lost]);
    if (!isComplete) {
      this.logger.log('Asked to stop downloading : ' + fullPath);
      rmSync(filePart, { force: true });
      this.progressionService.setProgression(ProgressionType.TORRENT, fullPath, 0, remote.size, undefined);
      return;
    }

    if (existsSync(filePart)) {
      renameSync(filePart, fileTrg);
    } else {
      this.logger.warn('Removed during the download : ' + fullPath);
    }
    this.progressionService.setProgression(ProgressionType.TORRENT, fullPath, remote.size, remote.size, downloadStarted);
  }

  private _getPartFile(fullPath: string): string {
    return join(this._pathDownload, this.progressionService.cleanFullFileName(fullPath)) + ProgressionService.PART_SUFFIX;
  }
}
