import { test } from 'rstack/test';
import assert from 'node:assert/strict';
import { color1FromCompiledCode, manifestFromProject } from '../src/project-manifest.ts';

// The publish path shells out to the bundled compiler, which rejects
// extension.isUnsandboxed until extend#4 ships, so the allowlist is covered here
// directly rather than through a publish.

function project(extension: any = {}, rest: any = {}) {
  return {
    version: '1.0.0',
    name: 'Probe',
    license: 'MIT',
    extension: { id: 'probe', ...extension },
    ...rest,
  };
}

test('isUnsandboxed is carried through from extend.yaml to the manifest', () => {
  const { errors, manifest } = manifestFromProject(project({ isUnsandboxed: true }), 'probe');
  assert.deepEqual(errors, []);
  assert.equal((manifest as any).isUnsandboxed, true);
});

test('an explicit isUnsandboxed: false is preserved rather than dropped', () => {
  const { errors, manifest } = manifestFromProject(project({ isUnsandboxed: false }), 'probe');
  assert.deepEqual(errors, []);
  assert.equal((manifest as any).isUnsandboxed, false);
});

test('an undeclared isUnsandboxed stays null so "absent" is distinguishable', () => {
  const { errors, manifest } = manifestFromProject(project(), 'probe');
  assert.deepEqual(errors, []);
  assert.equal((manifest as any).isUnsandboxed, null);
});

test('a string isUnsandboxed is rejected instead of being coerced', () => {
  const { errors, manifest } = manifestFromProject(project({ isUnsandboxed: 'true' }), 'probe');
  assert.equal(manifest, null);
  assert.equal(errors[0].field, 'extension.isUnsandboxed');
});

test('a numeric isUnsandboxed is rejected', () => {
  const { errors, manifest } = manifestFromProject(project({ isUnsandboxed: 1 }), 'probe');
  assert.equal(manifest, null);
  assert.equal(errors[0].field, 'extension.isUnsandboxed');
});

test('color1 is read from getInfo() in minified and pretty compiled output', () => {
  assert.equal(
    color1FromCompiledCode('getInfo(){return{id:"probe",color1:"#E8590C",blocks:[]}}'),
    '#E8590C',
  );
  assert.equal(
    color1FromCompiledCode('getInfo() {\n  return {\n    color1: "#0094FF",\n  };\n}'),
    '#0094FF',
  );
  assert.equal(color1FromCompiledCode('const info = { id: "probe" };'), null);
});

test('marketplace metadata is checked and carried into the manifest', () => {
  const { errors, manifest } = manifestFromProject(
    project(
      {},
      {
        category: 'utility',
        tags: ['blocks', 'math'],
        targets: ['turbowarp', 'penguinmod'],
        changelog: 'Adds two blocks.',
      },
    ),
    'probe',
  );
  assert.deepEqual(errors, []);
  assert.equal((manifest as any).category, 'utility');
  assert.deepEqual((manifest as any).tags, ['blocks', 'math']);
  assert.deepEqual((manifest as any).targets, ['turbowarp', 'penguinmod']);
  assert.equal((manifest as any).changelog, 'Adds two blocks.');
});

test('omitted marketplace metadata falls back to no category, no tags, all editors, and no changelog', () => {
  const { errors, manifest } = manifestFromProject(project(), 'probe');
  assert.deepEqual(errors, []);
  assert.equal((manifest as any).category, null);
  assert.deepEqual((manifest as any).tags, []);
  assert.deepEqual((manifest as any).targets, []);
  assert.equal((manifest as any).changelog, '');
});

test('invalid marketplace metadata is named', () => {
  const cases: Array<[any, string, RegExp]> = [
    [{ category: 'games' }, 'category', /Must be one of/],
    [{ tags: ['Blocks'] }, 'tags', /lower-case/],
    [{ tags: ['a', 'a'] }, 'tags', /Repeats/],
    [{ tags: Array.from({ length: 9 }, (_, i) => `t${i}`) }, 'tags', /at most 8/],
    [{ targets: [] }, 'targets', /Must list 1 to 3/],
    [{ targets: ['turbowarp', 'unknown'] }, 'targets', /one of/],
    [{ targets: ['turbowarp', 'turbowarp'] }, 'targets', /Repeats/],
    [{ changelog: 5 }, 'changelog', /Must be a string/],
    [{ changelog: 'a'.repeat(4001) }, 'changelog', /at most 4000/],
  ];
  for (const [rest, field, pattern] of cases) {
    const { errors, manifest } = manifestFromProject(project({}, rest), 'probe');
    assert.equal(manifest, null);
    assert.equal(errors[0].field, field);
    assert.match(errors[0].message, pattern);
  }
});

test('the allowlist still drops keys it does not name', () => {
  const { errors, manifest } = manifestFromProject(
    project({ isUnsandboxed: true, somethingElse: 'nope' }),
    'probe',
  );
  assert.deepEqual(errors, []);
  assert.equal((manifest as any).isUnsandboxed, true);
  assert.equal('somethingElse' in (manifest as any), false);
});
