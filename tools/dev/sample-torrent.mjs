// Adds to the seedbox of the development environment a torrent already complete, with random content.
// Usage: docker compose exec app node tools/dev/sample-torrent.mjs [name] [size in MB]
import Rtorrent from '@electorrent/node-rtorrent';
import { createHash, randomBytes } from 'crypto';
import { chownSync, closeSync, mkdirSync, openSync, writeSync } from 'fs';
import { join } from 'path';

const name = process.argv[2] ?? `Sample.${Date.now()}`;
const size = Number(process.argv[3] ?? 200);
if (!/^[\w. -]+$/.test(name) || /^\.+$/.test(name) || !(size > 0)) {
  throw new Error('Usage: sample-torrent.mjs [name] [size in MB]');
}
const MB = 1024 * 1024;

const directory = join(process.env.SEEDBOX_FTP_PATH, name);
const files = [
  { path: `${name}.mkv`, blocks: Math.ceil(size) },
  { path: `${name}.srt`, blocks: 1 },
];

mkdirSync(directory, { recursive: true });
const pieces = [];
for (const { path, blocks } of files) {
  const file = openSync(join(directory, path), 'w');
  for (let i = 0; i < blocks; i++) {
    const block = randomBytes(MB);
    writeSync(file, block);
    pieces.push(createHash('sha1').update(block).digest());
  }
  closeSync(file);
  chownSync(join(directory, path), 1000, 1000);
}
chownSync(directory, 1000, 1000);

const text = (value) => Buffer.concat([Buffer.from(`${Buffer.byteLength(value)}:`), Buffer.from(value)]);
const bencode = (value) => {
  if (typeof value === 'number') return Buffer.from(`i${value}e`);
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(bencode), Buffer.from('e')]);
  if (typeof value === 'string' || Buffer.isBuffer(value)) return text(value);
  const keys = Object.keys(value).sort();
  return Buffer.concat([Buffer.from('d'), ...keys.flatMap((key) => [text(key), bencode(value[key])]), Buffer.from('e')]);
};
const torrent = bencode({
  'creation date': Math.floor(Date.now() / 1000),
  info: { files: files.map(({ path, blocks }) => ({ length: blocks * MB, path: [path] })), name, 'piece length': MB, pieces: Buffer.concat(pieces), private: 1 },
});

const rtorrent = new Rtorrent({ mode: process.env.SEEDBOX_MODE, host: process.env.SEEDBOX_HOST, port: process.env.SEEDBOX_PORT, path: process.env.SEEDBOX_PATH });
rtorrent.get('load.raw_start', ['', torrent, `d.directory_base.set="${directory}"`], (err) => {
  if (err) {
    console.error(err);
    process.exitCode = 1;
  } else {
    console.log(`${name} added: ${size} MB`);
  }
});
