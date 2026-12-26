import { HttpException, HttpStatus, Injectable, Logger, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DownloadLink, FileMove, FilesFile, FilesStatus, MoveType } from '@seed-me-home/models';
import { Response } from 'express';

import { ProgressionService } from '@seed-me-home/progression';
import * as disk from 'diskusage';
import { createReadStream, existsSync, lstatSync, readdirSync, realpathSync, rmdirSync, stat, statSync, unlinkSync } from 'fs';
import { sign, verify } from 'jsonwebtoken';
import * as mv from 'mv';
import { basename, dirname, extname, join } from 'path';
import { attachmentHeader, isStrictlyInside } from './path.utils';

@Injectable()
export class FilesService {
  // in seconds
  private static readonly DOWNLOAD_LINK_DURATION = 5 * 60;

  readonly logger = new Logger(FilesService.name);

  constructor(private _configService: ConfigService, private progressionService: ProgressionService) {
    this.progressionService.init(this._configService.get('PATH_PROGRESS'), this._configService.get('SEEDBOX_FTP_PATH'), this._configService.get('PATH_DOWNLOAD'));
  }

  getStatus(): Promise<FilesStatus> {
    return new Promise<FilesStatus>((resolve) => {
      Promise.all([
        disk.check(this.progressionService.getPathLocal()).catch((reason) => {
          this.logger.error(reason);
        }),
        disk.check(this._configService.get('PATH_NAS')).catch((reason) => {
          this.logger.error(`Not found ${resolve(this._configService.get('PATH_NAS'))}`);
          this.logger.error(reason);
        }),
      ]).then((infos) => {
        const result = {} as FilesStatus;

        if (infos[0]) {
          result.free_disk_space_local = infos[0].free;
          result.total_disk_space_local = infos[0].total;
        }
        if (infos[1]) {
          result.free_disk_space_nas = infos[1].free;
          result.total_disk_space_nas = infos[1].total;
        }

        resolve(result);
      });
      //        .catch(reason => {
      //          this.logger.error(reason);
      //          reject(reason);
      //        })
    });
  }

  getFilesLocal(): Promise<FilesFile> {
    return this._getFiles(this._configService.get('PATH_DOWNLOAD'));
  }

  getFilesNas(): Promise<FilesFile> {
    return this._getFiles(this._configService.get('PATH_NAS'));
  }

  private _getFiles(filePath: string, level = 0): Promise<FilesFile> {
    return new Promise<FilesFile>((resolve, reject) => {
      // if (level === 0) {
      //   this.logger.debug('_getFiles '+level+' '+filePath);
      // }
      if (level > 20) {
        reject('Too many levels');
      }
      stat(filePath, (err, stats) => {
        if (err) {
          this.logger.error(err);
          return reject(new HttpException('File not found', HttpStatus.NOT_FOUND));
        }

        //this.logger.debug(stats);

        const result: FilesFile = {
          downloadStarted: undefined,
          path: basename(filePath),
          fullpath: realpathSync(filePath),
          size: stats.size,
          downloaded: stats.size,
          isDirectory: stats.isDirectory(),
          children: [],
          modifiedDate: stats.mtime,
        };

        if (!result.isDirectory) {
          const progress = this.progressionService.getProgressionFromPath(result.fullpath);
          if (progress) {
            result.size = +progress.size;
            result.downloaded = progress.value;
            result.downloadStarted = progress.downloadStarted;
          }
          //this.logger.debug(result);
          resolve(result);
        } else {
          result.size = 0;
          result.downloaded = 0;
          const promises = [];
          readdirSync(filePath).forEach((child) => {
            //console.log(path.join(root, child));
            if (!child.startsWith('.')) {
              promises.push(this._getFiles(join(filePath, child), level + 1));
            }
          });
          Promise.all(promises)
            .then((children) => {
              result.children = children;

              result.children.forEach((child) => {
                result.size += child.size;
                result.downloaded += child.downloaded;
                if (!result.downloadStarted || (child.downloadStarted && child.downloadStarted.getTime() < result.downloadStarted.getTime())) {
                  result.downloadStarted = child.downloadStarted;
                }
              });
              //console.log(children);
              //this.logger.debug(result);
              resolve(result);
            })
            .catch((raison) => {
              reject(raison);
            });
        }
      });
    });
  }

  removeFile(fullPath: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      //this.logger.debug(fullPath);

      // File exist ?
      try {
        fullPath = realpathSync(fullPath);
      } catch (e) {
        return reject(new HttpException('File not found', HttpStatus.NOT_FOUND));
      }
      //this.logger.debug(fullPath);

      // File in downloaded or Nas ?
      const isAuthorized = this._fileModificationAuthorized(fullPath);

      //this.logger.debug(isAuthorized);
      if (!isAuthorized) {
        return reject(new HttpException('Forbidden', HttpStatus.FORBIDDEN));
      }

      // Delete it
      try {
        this._deleteFolderRecursive(fullPath);
        resolve();
      } catch (e) {
        this.logger.error('cannot remove ' + fullPath);
        this.logger.error(e);
        return reject(new HttpException(e, HttpStatus.INTERNAL_SERVER_ERROR));
      }
    });
  }

  private _deleteFolderRecursive(fullPath: string) {
    if (existsSync(fullPath)) {
      if (lstatSync(fullPath).isDirectory()) {
        // Directory : remove the content
        readdirSync(fullPath).forEach((file) => {
          const curPath = join(fullPath, file);
          this._deleteFolderRecursive(curPath);
        });
        rmdirSync(fullPath);
      } else {
        // File : simply remove it
        unlinkSync(fullPath);
      }
    }
  }

  moveFile(fileMove: FileMove) {
    return new Promise<void>((resolve, reject) => {
      //this.logger.debug(fileMove);

      if (!fileMove || typeof fileMove.targetPath !== 'string' || !fileMove.targetPath.trim()) {
        return reject(new HttpException('Bad request', HttpStatus.BAD_REQUEST));
      }

      // Nas exist ?
      try {
        realpathSync(this._configService.get('PATH_NAS'));
      } catch (e) {
        return reject(new HttpException('Nas not found', HttpStatus.NOT_FOUND));
      }

      // File exist ?
      try {
        fileMove.sourceFullPath = realpathSync(fileMove.sourceFullPath);
      } catch (e) {
        return reject(new HttpException('File not found', HttpStatus.NOT_FOUND));
      }
      //this.logger.debug(fileMove.sourceFullPath);

      const isAuthorized = this._fileModificationAuthorized(fileMove.sourceFullPath);
      //this.logger.debug(isAuthorized);
      if (!isAuthorized) {
        return reject(new HttpException('Forbidden', HttpStatus.FORBIDDEN));
      }

      // calculate target full path
      const targetRoot = join(this._configService.get('PATH_NAS'), this._configService.get(fileMove.targetType === MoveType.series ? 'PATH_SERIES' : 'PATH_MOVIES'));
      let fullPathTarget = join(targetRoot, fileMove.targetPath);
      if (!isStrictlyInside(targetRoot, fullPathTarget)) {
        return reject(new HttpException('Forbidden', HttpStatus.FORBIDDEN));
      }

      // modify target full path depending on case
      const dirs = [];
      let dir = dirname(fullPathTarget);
      while (dir.length !== 1) {
        dirs.push(dir);
        dir = dirname(dir);
      }
      let replaced = '';
      let replacer = '';
      let previousFound = true;
      dirs.reverse().forEach((d0) => {
        if (previousFound) {
          const d = d0.replace(replaced, replacer);
          if (!existsSync(d)) {
            // search in parent (with no case)
            previousFound = false;
            readdirSync(dirname(d)).forEach((f) => {
              if (join(dirname(d), f).toLowerCase() === d.toLowerCase()) {
                previousFound = true;
                replaced = d0;
                replacer = join(dirname(d), f);
              }
            });
          }
        }
      });
      fullPathTarget = fullPathTarget.replace(replaced, replacer);

      // Move it
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const that = this;
      let mvDone = false;
      mv(fileMove.sourceFullPath, fullPathTarget, { mkdirp: true }, function (err) {
        if (err) {
          that.logger.error('cannot move "' + fileMove.sourceFullPath + '" to "' + fullPathTarget + '"');
          that.logger.error(err);
          mvDone = true;
          return reject(new HttpException(err, HttpStatus.INTERNAL_SERVER_ERROR));
        }
        if (!mvDone) {
          mvDone = true;
          resolve();
        }
      });
      setTimeout(() => {
        if (!mvDone) {
          mvDone = true;
          resolve();
        }
      }, 2000);
    });
  }

  /**
   * Create a link usable for a few minutes, only for this file
   */
  createDownloadLink(filePath: string): DownloadLink {
    const fullPath = this._getDownloadablePath(filePath);
    const token = sign({ fullPath }, this._getDownloadSecret(), { algorithm: 'HS256', expiresIn: FilesService.DOWNLOAD_LINK_DURATION });

    return { url: `/api/files_api/download?token=${encodeURIComponent(token)}` };
  }

  downloadFile(token: string, res: Response): StreamableFile {
    let filePath: string;
    try {
      filePath = (verify(token, this._getDownloadSecret(), { algorithms: ['HS256'] }) as { fullPath: string }).fullPath;
    } catch (e) {
      throw new HttpException('Not Authorized', HttpStatus.UNAUTHORIZED);
    }
    const fullPath = this._getDownloadablePath(filePath);

    res.type(extname(fullPath) || 'application/octet-stream');
    res.set({
      'Thumbnail-control': 'public, max-age=31536000',
      'Content-Disposition': attachmentHeader(basename(fullPath)),
    });

    return new StreamableFile(createReadStream(fullPath));
  }

  private _getDownloadablePath(filePath: string): string {
    let fullPath: string;
    let isFile: boolean;
    try {
      fullPath = realpathSync(filePath);
      isFile = statSync(fullPath).isFile();
    } catch (e) {
      throw new HttpException('Not Found', HttpStatus.NOT_FOUND);
    }
    if (!this._fileModificationAuthorized(fullPath)) {
      throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
    }
    if (!isFile) {
      throw new HttpException('Not a file', HttpStatus.BAD_REQUEST);
    }
    return fullPath;
  }

  /**
   * Not the secret of the session tokens, so that one can never be used as the other
   */
  private _getDownloadSecret(): string {
    return `${this._configService.get('AUTHENT_JWT_SECRET')}:download`;
  }

  /**
   * Is the file inside the download directory or the NAS (and not one of these directories) ?
   */
  private _fileModificationAuthorized(fullPath: string): boolean {
    const roots = ['PATH_DOWNLOAD', 'PATH_NAS']
      .map((name) => {
        try {
          return realpathSync(this._configService.get(name));
        } catch (e) {
          return null;
        }
      })
      .filter((root) => root);

    return !roots.includes(fullPath) && roots.some((root) => isStrictlyInside(root, fullPath));
  }
}
