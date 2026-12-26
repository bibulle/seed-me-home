import { BadRequestException, Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../authentication/admin.guard';
import { ApiReturn, DirectDownload } from '@seed-me-home/models';
import { DirectService } from './direct.service';

@Controller('direct')
@UseGuards(AdminGuard)
export class DirectController {
  constructor(private _directService: DirectService) {}

  @Get('direct-downloads')
  async getDownloads(): Promise<DirectDownload[]> {
    return this._directService.getDownloads();
  }

  @Post('add')
  addUrl(@Body('') body): Promise<ApiReturn> {
    if (!body || !body.url) {
      throw new BadRequestException();
    }

    let url: URL;
    try {
      url = new URL(body.url);
    } catch (e) {
      throw new BadRequestException();
    }

    return this._directService.addUrl(url);
  }

  @Post('remove')
  remopveUrl(@Body('') body): Promise<ApiReturn> {
    if (!body || !body.url) {
      throw new BadRequestException();
    }

    let url: URL;
    try {
      url = new URL(body.url);
    } catch (e) {
      throw new BadRequestException();
    }

    return this._directService.removeUrl(url);
  }
}
