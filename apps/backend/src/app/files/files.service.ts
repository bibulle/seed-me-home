import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DownloadLink, FileMove, FileMoveStatus, FileProgress, FilesFile, FilesStatus, MoveType } from '@seed-me-home/models';
import type { Response } from 'express';

import { ProgressionService } from '@seed-me-home/progression';
import { randomUUID } from 'crypto';
import { existsSync, lstatSync, promises, readdirSync, realpathSync, rmdirSync, Stats, statSync, unlinkSync } from 'fs';
import { sign, verify } from 'jsonwebtoken';
import * as mv from 'mv';
import { basename, dirname, join, resolve as resolvePath, sep } from 'path';
import { DiskUsage, getDiskUsage } from '../utils/disk.utils';
import { attachmentHeader, isStrictlyInside } from './path.utils';

@Injectable()
export class FilesService {
  // in seconds. Long enough to resume the download of a big file
  private static readonly DOWNLOAD_LINK_DURATION = 24 * 60 * 60;

  // in milliseconds
  private static readonly MOVE_ANSWER_DELAY = 2000;
  private static readonly MOVE_RESULT_DURATION = 60 * 60 * 1000;

  readonly logger = new Logger(FilesService.name);

  private readonly moves = new Map<string, { done: boolean; failed: boolean }>();

  constructor(private _configService: ConfigService, private progressionService: ProgressionService) {
    this.progressionService.init(this._configService.get('PATH_PROGRESS'), this._configService.get('SEEDBOX_FTP_PATH'), this._configService.get('PATH_DOWNLOAD'));
  }

  async getStatus(): Promise<FilesStatus> {
    const [local, nas] = await Promise.all([this._checkDisk(this.progressionService.getPathLocal()), this._checkDisk(this._configService.get('PATH_NAS'))]);
    const result = {} as FilesStatus;

    if (local) {
      result.free_disk_space_local = local.free;
      result.total_disk_space_local = local.total;
    }
    if (nas) {
      result.free_disk_space_nas = nas.free;
      result.total_disk_space_nas = nas.total;
    }
    return result;
  }

  private async _checkDisk(path: string): Promise<DiskUsage | undefined> {
    try {
      return await getDiskUsage(path);
    } catch (e) {
      this.logger.error(`Cannot read the disk status of ${path}`);
      this.logger.error(e);
    }
  }

  getFilesLocal(): Promise<FilesFile> {
    return this._getFiles(this._configService.get('PATH_DOWNLOAD'));
  }

  getFilesNas(): Promise<FilesFile> {
    return this._getFiles(this._configService.get('PATH_NAS'));
  }

  private async _getFiles(filePath: string, level = 0): Promise<FilesFile> {
    if (level > 20) {
      throw new Error('Too many levels');
    }

    let stats: Stats;
    let fullpath: string;
    let names: string[];
    try {
      stats = await promises.stat(filePath);
      fullpath = await promises.realpath(filePath);
      names = stats.isDirectory() ? await promises.readdir(filePath) : [];
    } catch (err) {
      if (level > 0 && err.code === 'ENOENT') {
        // removed, or renamed at the end of its download, since the directory was read
        return null;
      }
      this.logger.error(err);
      throw new HttpException('File not found', HttpStatus.NOT_FOUND);
    }

    const result: FilesFile = {
      downloadStarted: undefined,
      path: basename(filePath),
      fullpath,
      size: stats.size,
      downloaded: stats.size,
      isDirectory: stats.isDirectory(),
      children: [],
      modifiedDate: stats.mtime,
    };

    if (!result.isDirectory) {
      const suffix = ProgressionService.PART_SUFFIX;
      const isPart = fullpath.endsWith(suffix);
      const progress = this.progressionService.getProgressionFromPath(isPart ? fullpath.slice(0, -suffix.length) : fullpath);
      if (progress) {
        result.size = +progress.size;
        result.downloaded = progress.value;
        result.downloadStarted = progress.downloadStarted;
        if (isPart) {
          result.path = basename(filePath, suffix);
        }
      }
      return result;
    }

    const children = await Promise.all(names.filter((name) => !name.startsWith('.')).map((name) => this._getFiles(join(filePath, name), level + 1)));
    result.children = children.filter((child) => child);
    result.size = 0;
    result.downloaded = 0;
    result.children.forEach((child) => {
      result.size += child.size;
      result.downloaded += child.downloaded;
      if (!result.downloadStarted || (child.downloadStarted && child.downloadStarted.getTime() < result.downloadStarted.getTime())) {
        result.downloadStarted = child.downloadStarted;
      }
    });
    return result;
  }

  getProgress(): FileProgress[] {
    return this.progressionService.getRunning().map((progress) => ({
      path: this.progressionService.cleanFullFileName(progress.fullPath),
      size: progress.size,
      downloaded: progress.value,
      downloadStarted: progress.downloadStarted,
    }));
  }

  removeFile(fullPath: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      //this.logger.debug(fullPath);

      // File in downloaded or Nas ?
      try {
        fullPath = this._getAuthorizedPath(fullPath);
      } catch (e) {
        return reject(e);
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

  /**
   * Move a file to the NAS. A long move goes on after the answer: use getMove to know its result.
   */
  async moveFile(fileMove: FileMove): Promise<FileMoveStatus> {
    const { source, target } = await this._getMovePaths(fileMove);

    const id = randomUUID();
    const move = { done: false, failed: false };
    this.moves.set(id, move);

    const end = new Promise<void>((resolve) => {
      mv(source, target, { mkdirp: true }, (err) => {
        if (err) {
          this.logger.error(`cannot move "${source}" to "${target}"`);
          this.logger.error(err);
        }
        move.done = true;
        move.failed = !!err;
        setTimeout(() => this.moves.delete(id), FilesService.MOVE_RESULT_DURATION).unref();
        resolve();
      });
    });

    let timer: NodeJS.Timeout;
    await Promise.race([end, new Promise((resolve) => (timer = setTimeout(resolve, FilesService.MOVE_ANSWER_DELAY)))]);
    clearTimeout(timer);

    return this.getMove(id);
  }

  getMove(id: string): FileMoveStatus {
    const move = this.moves.get(id);
    if (!move) {
      throw new HttpException('Move not found', HttpStatus.NOT_FOUND);
    }
    if (move.failed) {
      throw new HttpException('File cannot be moved', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return { id, done: move.done };
  }

  private _getMovePaths(fileMove: FileMove): Promise<{ source: string; target: string }> {
    return new Promise((resolve, reject) => {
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

      // File in downloaded or Nas ?
      let source: string;
      try {
        source = this._getAuthorizedPath(fileMove.sourceFullPath);
      } catch (e) {
        return reject(e);
      }

      // calculate target full path
      const targetRoot = resolvePath(this._configService.get('PATH_NAS'), this._configService.get(fileMove.targetType === MoveType.series ? 'PATH_SERIES' : 'PATH_MOVIES'));
      // join, as an absolute target path is relative to this directory
      let fullPathTarget = resolvePath(join(targetRoot, fileMove.targetPath));
      if (!fullPathTarget.startsWith(targetRoot + sep)) {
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
          const d = d0.replace(replaced, () => replacer);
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
      fullPathTarget = fullPathTarget.replace(replaced, () => replacer);

      // Between two disks, mv would erase the existing directory
      if (existsSync(fullPathTarget) && (statSync(fullPathTarget).isDirectory() || statSync(source).isDirectory())) {
        return reject(new HttpException('Target already exists', HttpStatus.CONFLICT));
      }

      resolve({ source, target: fullPathTarget });
    });
  }

  /**
   * Create a link usable for one day, only for this file
   */
  createDownloadLink(filePath: string): DownloadLink {
    const fullPath = this._getDownloadablePath(filePath);
    const token = sign({ fullPath }, this._getDownloadSecret(), { algorithm: 'HS256', expiresIn: FilesService.DOWNLOAD_LINK_DURATION });

    return { url: `/api/files_api/download?token=${encodeURIComponent(token)}` };
  }

  downloadFile(token: string, res: Response): Promise<void> {
    let filePath: string;
    try {
      filePath = (verify(token, this._getDownloadSecret(), { algorithms: ['HS256'] }) as { fullPath: string }).fullPath;
    } catch (e) {
      throw new HttpException('Not Authorized', HttpStatus.UNAUTHORIZED);
    }
    const fullPath = this._getDownloadablePath(filePath);

    const { ino, mtimeMs, size } = statSync(fullPath);

    // Express answers to the Range and If-Range headers, so an interrupted download can be resumed
    return new Promise((resolve, reject) => {
      const options = {
        dotfiles: 'allow' as const,
        cacheControl: false,
        headers: {
          'Cache-Control': 'private, no-cache',
          'Content-Disposition': attachmentHeader(basename(fullPath)),
          // the default one is weak (W/...), and cannot be used by the browsers to resume
          ETag: `"${ino.toString(16)}-${size.toString(16)}-${mtimeMs.toString(16)}"`,
        },
      };
      res.sendFile(fullPath, options, (err: Error & { status?: number }) => {
        if (err && !res.headersSent) {
          return reject(new HttpException('File cannot be downloaded', err.status ?? HttpStatus.INTERNAL_SERVER_ERROR));
        }
        // once started, an error is a user who stops the download
        resolve();
      });
    });
  }

  private _getDownloadablePath(filePath: string): string {
    const fullPath = this._getAuthorizedPath(filePath);
    if (!statSync(fullPath).isFile()) {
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
   * Get the real path of a file, which must be inside the download directory or the NAS (and not one of these directories).
   * The disk is not accessed before the first check, to tell nothing about the files that are elsewhere.
   */
  private _getAuthorizedPath(filePath: string): string {
    if (typeof filePath !== 'string') {
      throw new HttpException('Bad request', HttpStatus.BAD_REQUEST);
    }
    const requestedPath = resolvePath(filePath);
    const roots = this._getRoots();

    for (const root of roots) {
      if (requestedPath.startsWith(root + sep)) {
        let fullPath: string;
        try {
          fullPath = realpathSync(requestedPath);
        } catch (e) {
          throw new HttpException('File not found', HttpStatus.NOT_FOUND);
        }
        // Check again, it could have been a symbolic link
        if (!roots.includes(fullPath) && roots.some((r) => isStrictlyInside(r, fullPath))) {
          return fullPath;
        }
      }
    }
    throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
  }

  private _getRoots(): string[] {
    return ['PATH_DOWNLOAD', 'PATH_NAS']
      .map((name) => {
        try {
          return realpathSync(this._configService.get(name));
        } catch (e) {
          return null;
        }
      })
      .filter((root) => root);
  }
}
