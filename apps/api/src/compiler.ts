import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertNoSymlinkAncestors,
  assertNoSymlinks,
  canonicalDirectory,
  inside,
  openNoFollow,
} from './safe-fs.ts';
import { extendConfigFilename } from './product.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_LOG_BYTES = 16384;
// The child may write anywhere in the project directory, so its output is
// bounded before it is read: a stray large file must not become an API-sized
// allocation. This sits above any output a real build can minify down to the
// configured blob limit.
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

// Read the compiler's output through a single descriptor, so the size check and
// the read observe the same file. Checking with stat() and then reading by path
// leaves a window in which the path can name a different (larger) file. The read
// stops at the first byte past the cap, so a small output never reserves the
// whole limit, and the buffer returned holds only what was read.
const READ_CHUNK_BYTES = 1024 * 1024;

export async function readBoundedOutput(file, maxBytes = MAX_OUTPUT_BYTES) {
  const info = await lstat(file);
  if (info.isSymbolicLink()) return { ok: false, reason: 'symlink' };
  let handle;
  try {
    handle = await openNoFollow(file);
  } catch (error) {
    if (error.code === 'ERR_SYMLINK') return { ok: false, reason: 'symlink' };
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) return { ok: false, reason: 'not-a-file' };
    if (info.size > maxBytes) return { ok: false, reason: 'too-large', size: info.size };
    const chunks: any[] = [];
    let size = 0;
    // The +1 is what detects a file that grew past the cap after stat(): the
    // loop stops as soon as one byte more than maxBytes has been read.
    while (size <= maxBytes) {
      const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, maxBytes + 1 - size));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      chunks.push(chunk.subarray(0, bytesRead));
      size += bytesRead;
    }
    if (size > maxBytes) {
      return { ok: false, reason: 'too-large', size };
    }
    return { ok: true, buffer: Buffer.concat(chunks, size), size };
  } finally {
    await handle.close();
  }
}

// The two bundled build tools. Extend 1+ ships its CLI under dist; Extend PR
// is the old pre-release package and keeps its CLI under src.
export const EXTEND_1 = { packageName: '@triflarejs/extend', cliPath: ['dist', 'cli.js'] };
export const EXTEND_PR = { packageName: '@triflare/extend', cliPath: ['src', 'cli.js'] };

function validatedCompilerPath(command) {
  if (typeof command !== 'string') return null;
  const trimmed = command.trim();
  if (!trimmed) return null;
  const resolved = path.resolve(trimmed);
  const ext = path.extname(resolved).toLowerCase();
  if (ext !== '.js' && ext !== '.mjs' && ext !== '.cjs') return null;
  return resolved;
}

// The bundled compiler lives behind Triflare Extend's package "exports" watch,
// so it cannot be imported by specifier; spawn it by absolute path instead.
// compiler.command names a Node.js script to run in place of it, so the path is
// resolved here: the child runs with the project as its cwd, and the read grant
// below has to be absolute to reach a script outside that directory.
function bundledCompilerPath({ packageName, cliPath }) {
  const segments = [...packageName.split('/'), ...cliPath];
  let dir = HERE;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', ...segments);
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(HERE, '..', 'node_modules', ...segments);
}

function nodeModulesRoot(file) {
  const parts = path.resolve(file).split(path.sep);
  const index = parts.lastIndexOf('node_modules');
  if (index === -1) return null;
  const root = parts.slice(0, index + 1).join(path.sep);
  return root === '' ? path.sep : root;
}

export function compilerCommand(config, bundled = EXTEND_1) {
  const command = config.compiler?.command;
  if (command == null) {
    return bundledCompilerPath(bundled);
  }
  const custom = validatedCompilerPath(command);
  if (!custom) {
    throw new Error(
      'Invalid compiler.command: expected a non-empty .js, .mjs, or .cjs script path.',
    );
  }
  return custom;
}

// Uploaded project code runs in this child, so it gets an allowlist rather than
// the server's environment: the database URL and any other credential the host
// passes in stay here. `extend build` needs nothing else to do its job.
const ALLOWED_ENV = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'TZ'];

export function compilerEnv(env = process.env): Record<string, string | undefined> {
  const allowed: Record<string, string | undefined> = { NO_COLOR: '1' };
  for (const name of ALLOWED_ENV) {
    if (env[name] !== undefined) allowed[name] = env[name];
  }
  return allowed;
}

// Node 25 introduced network permissions; 26 is the first version this app
// ships and tests with. On older versions `--permission` leaves sockets open,
// so a build could reach internal services even with no filesystem grant.
const MIN_COMPILER_NODE_MAJOR = 26;

export function compilerRuntimeIssue(version = process.versions.node) {
  const major = Number.parseInt(String(version).split('.')[0], 10);
  if (!Number.isInteger(major) || major < MIN_COMPILER_NODE_MAJOR) {
    return `The compiler requires Node.js ${MIN_COMPILER_NODE_MAJOR} or newer to deny network access (found ${version}).`;
  }
  return null;
}

export function assertCompilerRuntime(version = process.versions.node) {
  const issue = compilerRuntimeIssue(version);
  if (issue) throw new Error(issue);
}

function tailWithinBytes(text, limit) {
  const bytes = Buffer.from(text);
  let start = Math.max(0, bytes.length - limit);
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  return bytes.subarray(start).toString('utf8');
}

// Quote a word for a POSIX shell. Single quotes make everything else literal,
// so a path with spaces or quotes arrives as one argv entry, intact.
function shellQuote(word) {
  return `'${word.replace(/'/g, `'\\''`)}'`;
}

function capLog(text, dropped) {
  const bytes = Buffer.byteLength(text);
  if (dropped === 0 && bytes <= MAX_LOG_BYTES) return text;

  let truncated = dropped;
  while (true) {
    const marker = `… (${truncated} bytes cut) `;
    const tail = tailWithinBytes(text, MAX_LOG_BYTES - Buffer.byteLength(marker));
    const cut = dropped + bytes - Buffer.byteLength(tail);
    if (cut === truncated) return marker + tail;
    truncated = cut;
  }
}

// Compile an extracted project in place. Runs `extend build` in a child process
// with filesystem, address-space, and wall-time limits; returns the compiled bytes and
// the build log. `outFile` is forced so an extend.yaml with outputPath cannot move
// the build outside the sandbox directory.
// `allowBuildHooks` is set only when a moderator has approved a project that
// declares build.before/build.after: those hooks spawn shell commands, which
// the permission model refuses without --allow-child-process. Every other build
// keeps the default, so a hook cannot run before review.
export async function compileProject(
  config,
  projectDir,
  {
    outFile = null,
    limitShell = '/bin/sh',
    cli: resolvedCli = null,
    allowBuildHooks = false,
  }: any = {},
): Promise<any> {
  let cli;
  let root;
  let output;
  try {
    assertCompilerRuntime();
    // The compiler driver names the script; the sandbox below is shared by
    // every compiler, so a custom CLI gets the same limits as the bundled one.
    cli = resolvedCli ?? compilerCommand(config);
    // The grant and the output have to use the real path. Node follows symlinks
    // outside an allowed directory, so a lexical path through one is no boundary.
    root = await canonicalDirectory(projectDir);
    await assertNoSymlinks(root);
    const requested = path.resolve(outFile ?? path.join(projectDir, 'dist', 'extension.js'));
    if (!inside(path.resolve(projectDir), requested)) {
      throw new Error('The compiler output must stay inside the project directory.');
    }
    output = path.join(root, path.relative(path.resolve(projectDir), requested));
  } catch (error) {
    return { ok: false, error: error.message, log: '', durationMs: 0 };
  }

  return new Promise<any>((resolve) => {
    const memoryMb = config.compiler?.memoryMb ?? 192;
    const addressSpaceMb = config.compiler?.addressSpaceMb ?? 1536;
    const timeoutMs = config.compiler?.timeoutMs ?? 30_000;

    if (
      !Number.isSafeInteger(addressSpaceMb) ||
      addressSpaceMb < 1 ||
      !Number.isSafeInteger(addressSpaceMb * 1024)
    ) {
      resolve({
        ok: false,
        error: 'Invalid compiler address-space limit.',
        log: '',
        durationMs: 0,
      });
      return;
    }

    // The permission model denies reads outside the project and the registry's
    // own dependencies. Node 26 also denies sockets under --permission; the
    // version guard above is what keeps a build from running on a Node that
    // leaves egress open (see docs/hosting.md for the deployment boundary).
    const dependencyRoot = nodeModulesRoot(cli);
    const args = [
      `--max-old-space-size=${memoryMb}`,
      '--permission',
      `--allow-fs-read=${root}`,
      ...(dependencyRoot ? [`--allow-fs-read=${dependencyRoot}`] : []),
      // Node reads the entrypoint implicitly from 24.2 on, and a substituted
      // compiler lives outside both paths above. Its directory is granted too,
      // so a multi-file compiler can import the modules beside it.
      `--allow-fs-read=${path.dirname(cli)}`,
      `--allow-fs-read=${cli}`,
      `--allow-fs-write=${root}`,
      ...(allowBuildHooks ? ['--allow-child-process'] : []),
      cli,
      'build',
      '-c',
      extendConfigFilename(),
      '-o',
      output,
    ];

    const env = compilerEnv();

    // A build runs untrusted project code, so its output is bounded as it
    // arrives: truncating at the end would still let a chatty compiler grow
    // this process without limit. The tail is kept because that is where the
    // error is.
    let stdout = '';
    let stderr = '';
    let dropped = 0;
    const append = (current, chunk) => {
      const next = current + chunk;
      const bytes = Buffer.byteLength(next);
      if (bytes <= MAX_LOG_BYTES) return next;
      const tail = tailWithinBytes(next, MAX_LOG_BYTES);
      dropped += bytes - Buffer.byteLength(tail);
      return tail;
    };
    const log = () => capLog(`${stdout}${stderr ? `\n${stderr}` : ''}`.trim(), dropped);
    const started = Date.now();

    // The shell applies RLIMIT_AS before exec. If it cannot set the limit, it
    // exits 125 without starting Node. The shell is replaced by the compiler,
    // so the timeout kills the process whose memory is restricted. The build
    // command is single-quoted into the script rather than passed as further
    // shell arguments, so no path reaches the shell unquoted.
    const command = [process.execPath, ...args].map(shellQuote).join(' ');
    const script = `ulimit -v "$1" || exit 125
[ "$(ulimit -v)" = "$1" ] || exit 125
exec ${command}`;

    const child = spawn(
      limitShell,
      ['-c', script, 'triflare-build', String(addressSpaceMb * 1024)],
      {
        cwd: root,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
        windowsHide: true,
      },
    );
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => {
      resolve({
        ok: false,
        error: `Could not start the compiler: ${error.message}`,
        log: log(),
        durationMs: Date.now() - started,
      });
    });
    child.on('close', (code, signal) => {
      void (async () => {
        if (code !== 0 || (signal && signal !== 'SIGTERM')) {
          const reason =
            code === 125
              ? 'Could not enforce the compiler address-space limit.'
              : signal
                ? `Terminated by ${signal}${signal === 'SIGKILL' ? ' (timed out or out of memory)' : ''}.`
                : `Compiler exited with code ${code}.`;
          resolve({
            ok: false,
            error: reason,
            log: log(),
            durationMs: Date.now() - started,
          });
          return;
        }
        try {
          // Project code can create symlinks while it runs, including one at the
          // output path. Rewalk the tree before accepting anything from it.
          await assertNoSymlinks(root);
          await assertNoSymlinkAncestors(root, output);
        } catch (error) {
          resolve({
            ok: false,
            error: `The compiler output was rejected: ${error.message}`,
            log: log(),
            durationMs: Date.now() - started,
          });
          return;
        }
        try {
          const read = await readBoundedOutput(output);
          if (!read.ok) {
            resolve({
              ok: false,
              error:
                read.reason === 'too-large'
                  ? `The compiler wrote ${read.size} bytes, more than the ${MAX_OUTPUT_BYTES} allowed.`
                  : read.reason === 'symlink'
                    ? 'The compiler output is a symbolic link.'
                    : 'The compiler reported success but produced no regular file.',
              log: log(),
              durationMs: Date.now() - started,
            });
            return;
          }
          resolve({
            ok: true,
            code: read.buffer,
            size: read.size,
            log: log(),
            durationMs: Date.now() - started,
          });
        } catch (error) {
          resolve({
            ok: false,
            error: `The compiler reported success but produced no output: ${error.message}`,
            log: log(),
            durationMs: Date.now() - started,
          });
        }
      })();
    });
  });
}
