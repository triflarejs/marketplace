import { test } from 'rstack/test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  assertCompilerRuntime,
  compileProject,
  compilerCommand,
  compilerRuntimeIssue,
  EXTEND_PR,
  readBoundedOutput,
} from '../src/compiler.ts';

function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'triflare-compiler-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the bundled compiler is used only when no command is configured', () => {
  const bundled = compilerCommand({ compiler: { command: null } });
  assert.match(bundled, /@triflarejs\/extend\/dist\/cli\.js$/);
  assert.equal(compilerCommand({ compiler: {} }), bundled);
  assert.equal(compilerCommand({}), bundled);
  assert.match(compilerCommand({}, EXTEND_PR), /@triflare\/extend\/src\/cli\.js$/);
  assert.equal(
    compilerCommand({ compiler: { command: ' ./compiler.mjs ' } }),
    path.resolve('compiler.mjs'),
  );
});

test('rejected compiler commands fail before starting a build', async () => {
  for (const command of ['', '   ', './compiler.sh', 42]) {
    assert.throws(() => compilerCommand({ compiler: { command } }), /Invalid compiler\.command/);
    const result = await compileProject({ compiler: { command } }, '/nonexistent-project', {
      limitShell: '/nonexistent-shell',
    });
    assert.deepEqual(result, {
      ok: false,
      error: 'Invalid compiler.command: expected a non-empty .js, .mjs, or .cjs script path.',
      log: '',
      durationMs: 0,
    });
  }
});

test('the compiler requires a Node version that denies network permissions', () => {
  for (const version of ['20.0.0', '24.11.0', '25.0.0']) {
    assert.match(compilerRuntimeIssue(version)!, /Node\.js 26 or newer/);
    assert.throws(() => assertCompilerRuntime(version), /Node\.js 26 or newer/);
  }
  assert.equal(compilerRuntimeIssue('26.0.0'), null);
  assertCompilerRuntime();
});

test('a compiler child cannot open a socket', async (t) => {
  const dir = tempDir(t);
  const cli = path.join(dir, 'no-net.mjs');
  const server = net.createServer((socket) => socket.destroy());
  await new Promise<any>((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  t.onTestFinished(() => new Promise<any>((resolve) => server.close(resolve)));
  writeFileSync(
    cli,
    [
      "import { mkdirSync, writeFileSync } from 'node:fs';",
      "import { dirname } from 'node:path';",
      "import net from 'node:net';",
      'const out = process.argv.at(-1);',
      'mkdirSync(dirname(out), { recursive: true });',
      `const socket = net.connect(${(server.address() as any).port}, '127.0.0.1');`,
      "socket.on('error', (error) => writeFileSync(out, `${error.code}\\n`));",
      "socket.on('connect', () => { writeFileSync(out, 'connected\\n'); socket.destroy(); });",
    ].join('\n'),
  );

  const result = await compileProject({ compiler: { command: cli } }, dir);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.code.toString().trim(), 'ERR_ACCESS_DENIED');
});

test('a symlink anywhere in the project refuses the build before it starts', async (t) => {
  const dir = tempDir(t);
  const secret = path.join(dir, 'secret.js');
  writeFileSync(secret, 'secret');
  symlinkSync(secret, path.join(dir, 'linked.js'));
  const marker = path.join(dir, 'ran');
  const cli = path.join(dir, 'cli.mjs');
  writeFileSync(
    cli,
    [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(marker)}, 'ran');`,
      'writeFileSync(process.argv.at(-1), "ok");',
    ].join('\n'),
  );

  const result = await compileProject({ compiler: { command: cli } }, dir);
  assert.equal(result.ok, false);
  assert.match(result.error, /symbolic link/);
  assert.equal(existsSync(marker), false);
});

test('a symlink at the output path refuses the build before it starts', async (t) => {
  const dir = tempDir(t);
  const secret = path.join(dir, 'secret.js');
  writeFileSync(secret, 'secret');
  const output = path.join(dir, 'dist', 'extension.js');
  mkdirSync(path.dirname(output), { recursive: true });
  symlinkSync(secret, output);
  const marker = path.join(dir, 'ran');
  const cli = path.join(dir, 'cli.mjs');
  writeFileSync(
    cli,
    [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(marker)}, 'ran');`,
      'writeFileSync(process.argv.at(-1), "ok");',
    ].join('\n'),
  );

  const result = await compileProject({ compiler: { command: cli } }, dir);
  assert.equal(result.ok, false);
  assert.match(result.error, /symbolic link/);
  assert.equal(existsSync(marker), false);
});

test('bounded output reads refuse a symlink with no-follow semantics', async (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, 'target.js');
  writeFileSync(target, 'secret');
  symlinkSync(target, path.join(dir, 'link.js'));
  assert.deepEqual(await readBoundedOutput(path.join(dir, 'link.js'), 1024), {
    ok: false,
    reason: 'symlink',
  });
});
