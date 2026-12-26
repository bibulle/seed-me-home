import { Controller, Logger, Post, UseGuards } from '@nestjs/common';
import { Body } from '@nestjs/common/decorators/http/route-params.decorator';
import { AuthGuard } from '@nestjs/passport';
import { MessageLog, MessageLogLevel } from '@seed-me-home/models';

@Controller('')
export class AppController {
  readonly logger = new Logger('FrontEnd');

  @Post('/logs')
  @UseGuards(AuthGuard('jwt'))
  createLog(@Body() message: MessageLog) {
    let mess = message.message;
    if (message.additional && message.additional.length > 0) {
      mess += ' ' + JSON.stringify(message.additional[0]);
    }

    mess += ' (' + message.fileName + message.lineNumber + ')';
    // one log per line, so nobody can forge a fake entry
    mess = mess.replace(/[\r\n]+/g, ' | ');

    switch (message.level) {
      case MessageLogLevel.TRACE:
      case MessageLogLevel.DEBUG:
      case MessageLogLevel.INFO:
      case MessageLogLevel.LOG:
        this.logger.debug(mess);
        break;
      case MessageLogLevel.WARN:
        this.logger.warn(mess);
        break;
      case MessageLogLevel.ERROR:
      case MessageLogLevel.FATAL:
      default:
        this.logger.error(mess);
        break;
    }

    return message;
  }
}
