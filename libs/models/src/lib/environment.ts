export class Environment {
  version = '';
  hasTorrent: boolean;

  constructor(hasTorrent = true) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const versionJson = require('./version.json');

    this.version = versionJson.version;
    this.hasTorrent = hasTorrent;
  }
}
