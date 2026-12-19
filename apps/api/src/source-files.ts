import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sha256Hex } from './blobs.ts';
import { extractTarballBuffer } from './tarball.ts';

// Limits for the public source browser. The publish limit is 1 MB compressed,
// but a small archive can expand far past that, so extraction and reads are
// bounded independently.
export const MAX_EXTRACTED_SOURCE_BYTES = 8 * 1024 * 1024;
export const MAX_SOURCE_FILE_BYTES = 512 * 1024;
export const MAX_SOURCE_TEXT_CHARS = 200 * 1024;

export interface SourceArchiveFile {
  path: string;
  size: number;
  sha256: string;
  binary: boolean;
  text: string;
  truncated: boolean;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

async function walkFiles(root: string, dir: string, out: string[]) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(root, abs, out);
    } else if (entry.isFile()) {
      const relative = path.relative(root, abs);
      if (relative && !relative.split(path.sep).includes('..')) {
        out.push(abs);
      }
    }
  }
}

// Read every file out of a stored source tarball. Paths are relative to the
// archive root, and symlinks were rejected at extraction time.
export async function readSourceArchiveFiles(
  buffer: Buffer,
  { maxTotalBytes = MAX_EXTRACTED_SOURCE_BYTES }: { maxTotalBytes?: number } = {},
): Promise<SourceArchiveFile[]> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'triflare-source-'));
  try {
    await extractTarballBuffer(buffer, dir, { maxTotalBytes });
    const paths: string[] = [];
    await walkFiles(dir, dir, paths);
    const files: SourceArchiveFile[] = [];
    for (const abs of paths) {
      const bytes = await readFile(abs);
      const relative = path.relative(dir, abs).split(path.sep).join('/');
      if (bytes.length > MAX_SOURCE_FILE_BYTES) {
        files.push({
          path: relative,
          size: bytes.length,
          sha256: sha256Hex(bytes),
          binary: false,
          text: '',
          truncated: true,
        });
        continue;
      }
      const binary = bytes.includes(0);
      let text = '';
      if (!binary) {
        try {
          text = decoder.decode(bytes);
        } catch {
          // Invalid UTF-8 is shown as a binary file rather than mangled text.
          files.push({
            path: relative,
            size: bytes.length,
            sha256: sha256Hex(bytes),
            binary: true,
            text: '',
            truncated: false,
          });
          continue;
        }
      }
      const truncated = text.length > MAX_SOURCE_TEXT_CHARS;
      if (truncated) text = text.slice(0, MAX_SOURCE_TEXT_CHARS);
      files.push({
        path: relative,
        size: bytes.length,
        sha256: sha256Hex(bytes),
        binary,
        text,
        truncated,
      });
    }
    files.sort((a, b) => fileRank(a.path) - fileRank(b.path) || a.path.localeCompare(b.path));
    return files;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function fileRank(filePath: string) {
  if (filePath === 'extend.yaml') return 0;
  if (filePath === 'package.json') return 1;
  return filePath.startsWith('src/') ? 2 : 3;
}
