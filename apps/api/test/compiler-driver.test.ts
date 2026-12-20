import { test } from 'rstack/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/drivers/index.ts';
import { getDescriptor } from '../src/drivers/registry.ts';
import { makeConfig } from './helpers.ts';

test('Extend 1+ names the modern bundled CLI', () => {
  const descriptor = getDescriptor('compiler', 'extend');
  assert.ok(descriptor, 'the compiler kind has an Extend 1+ driver');
  assert.equal(descriptor.label, 'Extend 1+');
  assert.equal(descriptor.warning, undefined);
  const command = descriptor.command({ config: makeConfig(), driver: { options: {} } });
  assert.match(command, /node_modules[/\\]@triflarejs[/\\]extend[/\\]dist[/\\]cli\.js$/);
});

test('Extend PR names the old CLI and warns that it is potentially unsafe', () => {
  const descriptor = getDescriptor('compiler', 'extend-prerelease');
  assert.ok(descriptor, 'the compiler kind has an Extend PR driver');
  assert.equal(descriptor.label, 'Extend PR');
  assert.match(descriptor.warning, /potentially unsafe/i);
  assert.match(descriptor.warning, /v0\.3\.0/);
  const command = descriptor.command({ config: makeConfig(), driver: { options: {} } });
  assert.match(command, /node_modules[/\\]@triflare[/\\]extend[/\\]src[/\\]cli\.js$/);
});

test('a custom CLI is the script it names, and nothing else', () => {
  const descriptor = getDescriptor('compiler', 'custom-cli');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triflare-compiler-'));
  const script = path.join(dir, 'build.mjs');
  fs.writeFileSync(script, '// custom compiler\n');

  const command = descriptor.command({
    config: makeConfig(),
    driver: { options: { command: script } },
  });
  assert.equal(command, script);

  // A path that is not a Node script is refused when the instance is verified,
  // rather than at the first publish.
  for (const command of [path.join(dir, 'build.sh'), '', 42]) {
    const ctx = { config: makeConfig(), driver: { options: { command } } };
    assert.throws(() => descriptor.command(ctx), /compiler\.command/);
  }
});
