import { Controller, Get } from '@nestjs/common';
import { FilesService } from '../files/files.service';
import { RtorrentService } from '../rtorrent/rtorrent.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly filesService: FilesService,
    private readonly rtorrentService: RtorrentService
  ) {}

  @Get('')
  async getHealth(): Promise<{ status: string }> {
    // No detail here, this route is public
    await Promise.all([
      this.filesService.getStatus(),
      this.rtorrentService.getStatus(),
    ]);
    return { status: 'ok' };
  }
}
