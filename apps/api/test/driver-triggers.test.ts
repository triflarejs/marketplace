import { test } from 'rstack/test';
import assert from 'node:assert/strict';
import {
  normalizeTriggerDefinitions,
  TriggerInputError,
  validateTriggerInput,
} from '../src/drivers/triggers.ts';

test('a duplicate trigger id is refused at registration', () => {
  assert.throws(
    () =>
      normalizeTriggerDefinitions([
        { id: 'same', label: 'One', run: () => ({ summary: 'one' }) },
        { id: 'same', label: 'Two', run: () => ({ summary: 'two' }) },
      ]),
    /duplicate trigger "same"/,
  );
});

test('a trigger with a missing run function is refused at registration', () => {
  assert.throws(
    () => normalizeTriggerDefinitions([{ id: 'broken', label: 'Broken' }]),
    /has no run\(\)/,
  );
});

test('a trigger input field must have a known type', () => {
  assert.throws(
    () =>
      normalizeTriggerDefinitions([
        {
          id: 'bad',
          label: 'Bad',
          input: [{ key: 'value', label: 'Value', type: 'file' }],
          run: () => ({ summary: 'never' }),
        },
      ]),
    /invalid type/,
  );
});

test('trigger input validation coerces numbers and rejects bad values', () => {
  const fields = normalizeTriggerDefinitions([
    {
      id: 'fields',
      label: 'Fields',
      input: [
        { key: 'count', label: 'Count', type: 'number', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        { key: 'url', label: 'URL', type: 'url' },
        { key: 'flag', label: 'Flag', type: 'boolean' },
        { key: 'mode', label: 'Mode', type: 'select', options: [{ value: 'a', label: 'A' }] },
      ],
      run: () => ({ summary: 'ok' }),
    },
  ])[0];
  const { input, errors } = validateTriggerInput(fields.input, {
    count: '3',
    email: 'a@example.com',
    url: 'https://example.com',
    flag: true,
    mode: 'a',
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(input, {
    count: 3,
    email: 'a@example.com',
    url: 'https://example.com',
    flag: true,
    mode: 'a',
  });

  const bad = validateTriggerInput(fields.input, {
    count: 'nope',
    email: 'missing-at',
    url: 'ftp://example.com',
    flag: true,
    mode: 'b',
    extra: 1,
  });
  assert.deepEqual(bad.errors.map((error) => error.field).sort(), [
    'count',
    'email',
    'extra',
    'mode',
    'url',
  ]);
  assert.throws(() => validateTriggerInput(fields.input, []), TriggerInputError);
});
