import { test } from 'rstack/test';
import assert from 'node:assert/strict';
import { reporter } from '../src/logging.ts';

test('API logs use libconsole server mode with one timestamped plain line', () => {
  assert.equal(reporter.mode, 'server');

  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  try {
    reporter.log.info('probe line', { meta: { requestId: 'abc' } });
  } finally {
    process.stdout.write = original;
  }

  assert.equal(chunks.length, 1, 'an event writes one line');
  assert.match(chunks[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\s+info\s+probe line\n$/);
  assert.ok(!chunks[0].includes('\u001b['), 'server logs stay plain text');
  assert.ok(!chunks[0].includes('requestId'), 'server mode does not render metadata');
});

test('long server log lines are not wrapped', () => {
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  try {
    reporter.log.info('x'.repeat(200));
  } finally {
    process.stdout.write = original;
  }

  assert.equal(chunks.length, 1, 'a long event stays on one line');
  assert.equal(chunks[0].trimEnd().split('\n').length, 1);
  assert.ok(chunks[0].includes('x'.repeat(200)));
});

test('warnings and errors go to stderr in server mode', () => {
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    reporter.log.warn('careful');
    reporter.log.error('failed');
  } finally {
    process.stderr.write = original;
  }

  assert.equal(chunks.length, 2);
  assert.match(chunks[0], /\s+warn\s+careful\n$/);
  assert.match(chunks[1], /\s+error\s+failed\n$/);
});
