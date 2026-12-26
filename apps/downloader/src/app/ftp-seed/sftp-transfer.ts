import { promises as fs } from 'fs';
import type { SFTPWrapper, Stats } from 'ssh2';

const CHUNK_SIZE = 32 * 1024;
const CONCURRENCY = 64;

export interface RemoteFile {
  handle: Buffer;
  size: number;
  // in milliseconds
  modified: number;
}

export function openRemoteFile(sftp: SFTPWrapper, path: string): Promise<RemoteFile> {
  return new Promise((resolve, reject) => {
    sftp.open(path, 'r', (err, handle) => {
      if (err) {
        return reject(new Error(`${err.message} : ${path}`));
      }
      const result = (stats: Stats) => resolve({ handle, size: stats.size, modified: stats.mtime * 1000 });
      // some servers do not know fstat
      sftp.fstat(handle, (err2, stats) => (err2 ? sftp.stat(path, (err3, stats2) => (err3 ? reject(err3) : result(stats2))) : result(stats)));
    });
  });
}

/**
 * Get the end of a file, from the given position.
 * Many blocks are asked at the same time, but they are written in order: whatever happens, the size of the local file
 * is what has really been received, and the transfer can be resumed from there (fastGet of ssh2 cannot do that).
 *
 * @param onProgress called after each block, return false to stop the transfer
 * @returns false if the transfer has been stopped
 */
export async function getRemoteFile(sftp: SFTPWrapper, remote: RemoteFile, target: string, start: number, onProgress: (received: number) => boolean): Promise<boolean> {
  const file = await fs.open(target, start ? 'r+' : 'w');
  try {
    const blocks: Promise<Buffer>[] = [];
    let asked = start;
    let received = start;

    while (received < remote.size) {
      while (asked < remote.size && blocks.length < CONCURRENCY) {
        const block = readBlock(sftp, remote.handle, asked, Math.min(CHUNK_SIZE, remote.size - asked));
        // the error is thrown when the block is awaited, if it ever is
        block.catch(() => undefined);
        blocks.push(block);
        asked += CHUNK_SIZE;
      }

      const data = await blocks.shift();
      await file.write(data, 0, data.length, received);
      received += data.length;

      if (!onProgress(received)) {
        return false;
      }
    }
    return true;
  } finally {
    await file.close();
  }
}

async function readBlock(sftp: SFTPWrapper, handle: Buffer, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const read = await new Promise<number>((resolve, reject) => {
      sftp.read(handle, buffer, done, length - done, position + done, (err, bytesRead) => (err ? reject(err) : resolve(bytesRead)));
    });
    if (!read) {
      throw new Error('The remote file is shorter than expected');
    }
    done += read;
  }
  return buffer;
}
