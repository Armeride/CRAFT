import { chmod, mkdir, readFile, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { metricsSnapshot, resetMetrics } from '../../domain/src/instrumentation.js';
import { ValidationFailure } from '../../domain/src/model.js';
import { captureFiles } from './files.js';
import { fixtureCopy, removeFixture } from './test-helpers.js';

const roots: string[] = [];
afterEach(async () => { vi.useRealTimers(); await Promise.all(roots.splice(0).map(removeFixture)); });
const project = async () => { const root = await fixtureCopy('valid-minimal'); roots.push(root); return root; };
const counts = () => { const metrics = metricsSnapshot(); return { hit: metrics['fs.sourceCache.hit']?.calls ?? 0, miss: metrics['fs.sourceCache.miss']?.calls ?? 0 }; };
/** Pretends the fixture files were written long ago, outside the racy-clean window. */
const later = (seconds: number) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + seconds * 1000); };

it('shares only the PNG encoding across paths and recomputes the digest after a same-size edit', async () => {
  const root = await project(), bytes = Buffer.alloc(8192, 47);
  await writeFile(join(root, 'a.png'), bytes);
  await writeFile(join(root, 'b.png'), bytes);
  resetMetrics();
  const files = await captureFiles(root, false);
  expect(metricsSnapshot()['png.encoding.created']?.calls).toBe(1);
  expect(metricsSnapshot()['png.encoding.reused']?.calls).toBe(1);
  expect(files.get('b.png')).toMatchObject({ path: 'b.png', contentBase64: files.get('a.png')?.contentBase64 });
  bytes[7000] = 88;
  await writeFile(join(root, 'b.png'), bytes);
  const next = await captureFiles(root, false);
  expect(next.get('b.png')?.digest).not.toBe(files.get('b.png')?.digest);
  expect(next.get('b.png')?.contentBase64).toBe(bytes.toString('base64'));
});

it('reuses unchanged files and reads every changed one again', async () => {
  const root = await project(), readme = join(root, 'README.md');
  // A whole-second mtime can be restored exactly; Date-based utimes would truncate sub-millisecond parts.
  const mtime = Math.floor(Date.now() / 1000) - 100;
  await utimes(readme, mtime, mtime);
  later(10);
  const first = await captureFiles(root);
  resetMetrics();
  const second = await captureFiles(root);
  expect(counts()).toEqual({ hit: first.size, miss: 0 });
  expect([...second.values()]).toEqual([...first.values()]);

  // Same size, original mtime restored: only ctime shows the change, and it is enough.
  const original = await readFile(readme), times = await stat(readme, { bigint: true });
  await writeFile(readme, Buffer.from(original.toString('utf8').replace(/./u, character => character === 'X' ? 'Y' : 'X')));
  await utimes(readme, mtime, mtime);
  const restored = await stat(readme, { bigint: true });
  expect([restored.size, restored.mtimeNs]).toEqual([times.size, times.mtimeNs]);
  expect(restored.ctimeNs).not.toBe(times.ctimeNs);
  later(20);
  resetMetrics();
  const changed = await captureFiles(root);
  expect(counts()).toEqual({ hit: first.size - 1, miss: 1 });
  expect(changed.get('README.md')?.digest).not.toBe(first.get('README.md')?.digest);
  expect(changed.get('README.md')?.text).toBe((await readFile(readme, 'utf8')));
});

it('does not cache files changed within the racy-clean window', async () => {
  const root = await project();
  // A copy may keep the source timestamps (Windows CopyFile does), so rewrite every file to make it fresh.
  const paths = [...(await captureFiles(root)).keys()];
  await Promise.all(paths.map(async path => { const file = join(root, path); await writeFile(file, await readFile(file)); }));
  await captureFiles(root);
  resetMetrics();
  const again = await captureFiles(root);
  expect(counts()).toEqual({ hit: 0, miss: again.size });
});

it('rejects a cached file path replaced by a symbolic link or junction', async () => {
  const root = await project(), readme = join(root, 'README.md');
  later(10);
  await captureFiles(root);
  await rename(readme, join(root, 'README.real'));
  try {
    await symlink(join(root, 'README.real'), readme);
  } catch (error) {
    if (process.platform !== 'win32' || !(error instanceof Error) || !('code' in error) || error.code !== 'EPERM') throw error;
    // Windows can deny file symlinks. A junction exercises the same Dirent link check at the cached path.
    await symlink(join(root, 'tasks'), readme, 'junction');
  }
  const capture = captureFiles(root);
  await expect(capture).rejects.toBeInstanceOf(ValidationFailure);
  await expect(capture).rejects.toMatchObject({ diagnostics: [{ code: 'PATH_SYMLINK', path: 'README.md' }] });
});

it('returns files in name-sorted depth-first order and fails where the ordered walk fails', async () => {
  const root = await project(), working = join(root, 'tasks/task_a/working');
  await Promise.all(['a.b', 'a-b', 'a/b', 'a/a', 'b'].map(async name => {
    await mkdir(join(working, name, '..'), { recursive: true });
    await writeFile(join(working, name), name);
  }));
  const paths = [...(await captureFiles(root)).keys()].filter(path => path.startsWith('tasks/task_a/working/'));
  // Depth-first by sorted names: directory a (and its files) precede a-b and a.b. A plain string sort
  // of full paths would put a-b and a.b first, so this pins the walk order, not just the set of files.
  expect(paths.map(path => path.slice('tasks/task_a/working/'.length))).toEqual(['a/a', 'a/b', 'a-b', 'a.b', 'b']);

  const deep = join(working, ...Array.from({ length: 66 }, () => 'd'));
  await mkdir(deep, { recursive: true });
  await writeFile(join(deep, 'x.md'), 'x');
  await expect(captureFiles(root)).rejects.toThrow(ValidationFailure);
  await rm(join(working, 'd'), { recursive: true });

  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    const closed = join(working, 'closed');
    await mkdir(closed); await writeFile(join(closed, 'x.md'), 'x'); await chmod(closed, 0o000);
    try { await expect(captureFiles(root)).rejects.toMatchObject({ code: 'EACCES' }); }
    finally { await chmod(closed, 0o755); }
  }
});
