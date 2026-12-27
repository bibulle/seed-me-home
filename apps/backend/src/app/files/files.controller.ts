import { Body, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileMove } from '@seed-me-home/models';
import type { DownloadLink, FileMoveStatus, FileProgress, FilesFile, FilesStatus } from '@seed-me-home/models';
import type { Response } from 'express';
import { FilesService } from './files.service';

class FileFullPath {
  fullpath: string;
}

@Controller('files_api')
export class FilesController {
  // readonly logger = new Logger(FilesController.name);

  constructor(private readonly filesService: FilesService) {}

  @Get('status')
  @UseGuards(AuthGuard('jwt'))
  async getStatus(): Promise<FilesStatus> {
    return this.filesService.getStatus();
  }

  @Get('local')
  @UseGuards(AuthGuard('jwt'))
  async getFilesLocal(): Promise<FilesFile> {
    return this.filesService.getFilesLocal();
  }

  @Get('nas')
  @UseGuards(AuthGuard('jwt'))
  async getFilesNas(): Promise<FilesFile> {
    return this.filesService.getFilesNas();
  }

  /**
   * Cheap: called every few seconds by the open pages while a file is being downloaded
   */
  @Get('progress')
  @UseGuards(AuthGuard('jwt'))
  getProgress(): FileProgress[] {
    return this.filesService.getProgress();
  }

  @Post('remove')
  @UseGuards(AuthGuard('jwt'))
  async removeFile(@Body() fileFullPath: FileFullPath): Promise<void> {
    return this.filesService.removeFile(fileFullPath.fullpath);
  }

  @Post('move')
  @UseGuards(AuthGuard('jwt'))
  async moveFile(@Body() fileMove: FileMove): Promise<FileMoveStatus> {
    return this.filesService.moveFile(fileMove);
  }

  @Get('move/:id')
  @UseGuards(AuthGuard('jwt'))
  getMove(@Param('id') id: string): FileMoveStatus {
    return this.filesService.getMove(id);
  }

  @Post('download-link')
  @UseGuards(AuthGuard('jwt'))
  createDownloadLink(@Body() fileFullPath: FileFullPath): DownloadLink {
    return this.filesService.createDownloadLink(fileFullPath.fullpath);
  }

  /**
   * Opened directly by the browser (no Authorization header), so protected by the token of the link
   */
  @Get('download')
  downloadFile(@Query('token') token: string, @Res() res: Response): Promise<void> {
    return this.filesService.downloadFile(token, res);
  }
}
