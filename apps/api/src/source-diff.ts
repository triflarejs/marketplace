// Line diff for the public source browser. Computed on the server so the UI
// and any future client read the same hunks. Lifted from a plain LCS table and
// capped: very large files are reported as too large instead of spending time
// or memory on them.

const CONTEXT_LINES = 3;
const MAX_DIFF_CELLS = 1_000_000;
const MAX_DIFF_LINES = 4000;
const MAX_DIFF_BYTES = 500 * 1024;

export interface DiffLine {
  type: 'context' | 'add' | 'del';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  status: 'added' | 'removed' | 'modified';
  additions: number;
  deletions: number;
  binary?: boolean;
  tooLarge?: boolean;
  hunks?: DiffHunk[];
}

export interface SourceFileForDiff {
  path: string;
  text: string;
  binary?: boolean;
}

export function diffSourceFiles(
  leftFiles: SourceFileForDiff[],
  rightFiles: SourceFileForDiff[],
): FileDiff[] {
  const left = new Map(leftFiles.map((file) => [file.path, file]));
  const right = new Map(rightFiles.map((file) => [file.path, file]));
  const allPaths = [...new Set([...left.keys(), ...right.keys()])].sort();
  const out: FileDiff[] = [];
  for (const filePath of allPaths) {
    const a = left.get(filePath);
    const b = right.get(filePath);
    if (!a && !b) continue;
    if (a && !b) {
      const changed = countLines(a.text);
      out.push({ path: filePath, status: 'removed', additions: 0, deletions: changed });
      continue;
    }
    if (!a && b) {
      const changed = countLines(b.text);
      out.push({ path: filePath, status: 'added', additions: changed, deletions: 0 });
      continue;
    }
    if (a!.text === b!.text) continue;
    if (a!.binary || b!.binary) {
      out.push({ path: filePath, status: 'modified', additions: 0, deletions: 0, binary: true });
      continue;
    }
    const result = diffText(a!.text, b!.text);
    out.push({ path: filePath, status: 'modified', ...result });
  }
  return out;
}

function countLines(text: string) {
  if (text === '') return 0;
  return text.split('\n').length;
}

function diffText(before: string, after: string) {
  const a = before.split('\n');
  const b = after.split('\n');
  const bytes = Buffer.byteLength(before) + Buffer.byteLength(after);
  if (bytes > MAX_DIFF_BYTES || a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return { additions: 0, deletions: 0, tooLarge: true };
  }
  if (a.length * b.length > MAX_DIFF_CELLS) {
    return { additions: 0, deletions: 0, tooLarge: true };
  }

  // LCS table: dp[i][j] is the LCS length of a[i..] and b[j..].
  const width = b.length + 1;
  const dp = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i * width + j] =
        a[i] === b[j]
          ? dp[(i + 1) * width + j + 1] + 1
          : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }

  const ops: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ type: 'context', text: a[i], oldLine, newLine });
      i += 1;
      j += 1;
      oldLine += 1;
      newLine += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      ops.push({ type: 'del', text: a[i], oldLine });
      i += 1;
      oldLine += 1;
    } else {
      ops.push({ type: 'add', text: b[j], newLine });
      j += 1;
      newLine += 1;
    }
  }
  while (i < a.length) {
    ops.push({ type: 'del', text: a[i], oldLine });
    i += 1;
    oldLine += 1;
  }
  while (j < b.length) {
    ops.push({ type: 'add', text: b[j], newLine });
    j += 1;
    newLine += 1;
  }

  let additions = 0;
  let deletions = 0;
  for (const op of ops) {
    if (op.type === 'add') additions += 1;
    else if (op.type === 'del') deletions += 1;
  }

  return { additions, deletions, hunks: buildHunks(ops) };
}

function buildHunks(ops: DiffLine[]): DiffHunk[] {
  const changed: number[] = [];
  for (let index = 0; index < ops.length; index += 1) {
    if (ops[index].type !== 'context') changed.push(index);
  }
  if (changed.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  for (const index of changed) {
    const start = Math.max(0, index - CONTEXT_LINES);
    const end = Math.min(ops.length - 1, index + CONTEXT_LINES);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  return ranges.map(([start, end]) => {
    const lines = ops.slice(start, end + 1);
    const oldLines = lines.filter((line) => line.type !== 'add');
    const newLines = lines.filter((line) => line.type !== 'del');
    const oldStart = oldLines[0]?.oldLine ?? 0;
    const newStart = newLines[0]?.newLine ?? 0;
    const oldCount = oldLines.length;
    const newCount = newLines.length;
    return {
      header: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
      lines,
    };
  });
}
