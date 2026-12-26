import { execFileSync } from 'child_process';
import { tmpdir } from 'os';
import { getDiskUsage } from './disk.utils';

describe('getDiskUsage', () => {
  it('should give the same size as df', async () => {
    const [, total] = execFileSync('df', ['-B1', '-P', tmpdir()], { encoding: 'utf8' }).split('\n')[1].split(/\s+/);
    const usage = await getDiskUsage(tmpdir());
    expect(usage.total).toBe(+total);
    expect(usage.free).toBeGreaterThanOrEqual(0);
    expect(usage.free).toBeLessThanOrEqual(usage.total);
  });

  it('should fail when the directory does not exist', async () => {
    await expect(getDiskUsage('/does/not/exist')).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
