import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { create as createTar, extract as extractTar } from 'tar';
import { assertNoSymlinks } from './safe-fs.ts';

const MAX_ENTRIES = 1000;

// Relative paths of the regular files under root, in the form a tarball uses.
// Symlinks are not followed, so the result matches what extraction creates.
export async function listFiles(root) {
  const files: string[] = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(abs);
      else if (entry.isFile()) {
        files.push(path.relative(root, abs).split(path.sep).join('/'));
      }
    }
  }
  await walk(root);
  return files;
}

// Pack a list of files (relative to cwd) into an in-memory gzip tarball.
export async function createTarballBuffer(cwd, files, { gzip = true } = {}) {
  const stream = createTar({ gzip, portable: true, cwd }, files);
  const chunks: any[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

// A path is accepted only when it is relative and resolves inside destDir. tar
// also checks this, but doing it in the filter keeps `seen` honest: an entry tar
// later rejects must not be reported as extracted or spend the entry cap.
function isSafeEntryPath(destDir, filePath) {
  if (filePath.includes('\0')) return false;
  const normalized = filePath.replaceAll('\\', '/');
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('//') ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.split('/').includes('..')
  ) {
    return false;
  }
  const relative = path.relative(destDir, path.resolve(destDir, normalized));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// Expand an in-memory gzip tarball into destDir. Extraction is bounded: entries
// that escape the destination, symlink out of it, or would push past the byte
// and entry-count caps are skipped, so a hostile archive cannot write outside
// the sandbox or exhaust the disk.
export async function extractTarballBuffer(buffer, destDir, { maxTotalBytes = Infinity } = {}) {
  await assertNoSymlinks(destDir);
  let accounted = 0;
  const seen: any[] = [];
  await extractTar({
    cwd: destDir,
    input: buffer,
    preservePaths: false,
    onwarn: () => {},
    filter: (filePath, entry) => {
      if (!isSafeEntryPath(destDir, filePath)) return false;
      if (entry.type === 'SymbolicLink' || entry.type === 'Link') return false;
      if (seen.length >= MAX_ENTRIES) return false;
      if (accounted + Math.max(entry.size, 0) > maxTotalBytes) return false;
      accounted += Math.max(entry.size, 0);
      seen.push(filePath);
      return true;
    },
  });
  await assertNoSymlinks(destDir);
  return seen;
}
