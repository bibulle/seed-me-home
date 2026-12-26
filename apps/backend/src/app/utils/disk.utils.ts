import { statfs } from 'fs/promises';

export interface DiskUsage {
  // in bytes
  free: number;
  total: number;
}

export async function getDiskUsage(path: string): Promise<DiskUsage> {
  const { bsize, bfree, blocks } = await statfs(path);
  return { free: bfree * bsize, total: blocks * bsize };
}
