import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

const NOFOLLOW = constants.O_NOFOLLOW ?? 0;

// Untrusted code runs with a filesystem grant rooted in a scratch directory.
// Node follows symbolic links even when the target is outside that grant, so
// every path it may read or write is checked with lstat (which does not follow)
// before the path is used.
export async function assertNoSymlinks(root) {
  const info = await lstat(root);
  if (info.isSymbolicLink()) {
    throw new Error('The compiler directory must not be a symbolic link.');
  }
  const pending = [root];
  while (pending.length > 0) {
    const dir = pending.pop();
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      const entryInfo = await lstat(file);
      if (entryInfo.isSymbolicLink()) {
        throw new Error(
          `The compiler directory contains a symbolic link: ${path.relative(root, file)}.`,
        );
      }
      if (entryInfo.isDirectory()) pending.push(file);
    }
  }
}

export function inside(root, target) {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}

// Check each component separately: a stat of the final path would follow a
// symlinked parent and report the target as an ordinary file.
export async function assertNoSymlinkAncestors(root, target) {
  if (!inside(root, target)) {
    throw new Error('The compiler output must stay inside the project directory.');
  }
  let current = root;
  for (const part of path.relative(root, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink()) {
      throw new Error('The compiler output path passes through a symbolic link.');
    }
  }
}

export async function canonicalDirectory(dir) {
  const absolute = path.resolve(dir);
  const info = await lstat(absolute);
  if (info.isSymbolicLink()) {
    throw new Error('The compiler project directory must not be a symbolic link.');
  }
  return realpath(absolute);
}

// O_NOFOLLOW closes the gap between lstat and open for the final component. The
// descriptor is also stat'ed before it is read, so a directory swapped in at the
// same path cannot be read as a file.
export async function openNoFollow(file) {
  try {
    return await open(file, constants.O_RDONLY | NOFOLLOW);
  } catch (error) {
    if (error.code === 'ELOOP') {
      const info = await lstat(file).catch(() => null);
      if (info?.isSymbolicLink()) {
        const symlinkError = new Error('Refusing to read a symbolic link.');
        (symlinkError as any).code = 'ERR_SYMLINK';
        throw symlinkError;
      }
    }
    throw error;
  }
}
