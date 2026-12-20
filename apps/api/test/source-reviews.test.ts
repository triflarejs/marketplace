import { test, beforeAll as before, beforeEach, afterAll as after } from 'rstack/test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  apiPath,
  approveVersion,
  bearer,
  boot,
  publishProject,
  resetDb,
  signupAndAccept,
  uniqNs,
} from './helpers.ts';
import { diffSourceFiles } from '../src/source-diff.ts';

let app;
let db;

before(async () => {
  ({ app, db } = await boot());
});
beforeEach(resetDb);
after(async () => {
  await (await boot()).db.$disconnect();
});

async function setup() {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const viewer = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;
  await publishProject(app, ns, 'alpha', owner.token, {
    code: '// alpha one',
    publicSource: true,
  });
  await approveVersion(app, admin.token, ns, 'alpha', '1.0.0');
  return { admin, owner, viewer, ns };
}

test('public source is opt-in and owners can still read their source', async () => {
  const { admin, owner, viewer, ns } = await setup();
  await publishProject(app, ns, 'beta', owner.token, { code: '// beta' });

  await request(app)
    .get(apiPath(`/@${ns}/beta/versions/1.0.0/source/files`))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/beta/versions/1.0.0/source/files`))
    .set(bearer(viewer.token))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/beta/versions/1.0.0/source/files`))
    .set(bearer(owner.token))
    .expect(200);
  await request(app)
    .get(apiPath(`/@${ns}/beta/versions/1.0.0/source/files`))
    .set(bearer(admin.token))
    .expect(200);

  const detail = await request(app)
    .get(apiPath(`/@${ns}/beta`))
    .expect(200);
  assert.equal(detail.body.versions[0].sourcePublic, undefined);
});

test('public source files, file reads, traversal, and diff', async () => {
  const { admin, owner, viewer, ns } = await setup();
  await publishProject(app, ns, 'alpha', owner.token, {
    version: '1.1.0',
    code: '// alpha two\nconst extra = 1;',
    publicSource: true,
  });

  const listed = await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/files`))
    .expect(200);
  assert.equal(listed.body.publicSource, true);
  assert.match(listed.body.digest, /^[0-9a-f]{64}$/);
  assert.equal(listed.body.review, null);
  const paths = listed.body.files.map((file) => file.path);
  assert.ok(paths.includes('extend.yaml'));
  assert.ok(paths.includes('package.json'));
  assert.ok(paths.includes('src/index.js'));
  for (const file of listed.body.files) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/);
    assert.equal(typeof file.size, 'number');
  }

  const file = await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/file`))
    .query({ path: 'src/index.js' })
    .expect(200);
  assert.match(file.body.text, /\/\/ alpha one/);
  assert.equal(file.body.binary, false);
  assert.equal(file.body.truncated, false);

  await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/file`))
    .query({ path: '../etc/passwd' })
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/file`))
    .expect(422);

  const diff = await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/diff/1.1.0`))
    .expect(200);
  assert.equal(diff.body.from, '1.0.0');
  assert.equal(diff.body.to, '1.1.0');
  assert.equal(diff.body.tooLarge, false);
  const changed = diff.body.files.find((entry) => entry.path === 'src/index.js');
  assert.ok(changed);
  assert.equal(changed.status, 'modified');
  assert.ok(changed.additions >= 1);
  assert.ok(Array.isArray(changed.hunks));
  assert.ok(changed.hunks.length >= 1);

  const detail = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .expect(200);
  const versionRows = detail.body.versions as Array<{
    version: string;
    sourcePublic?: boolean;
  }>;
  const versions = new Map(versionRows.map((row) => [row.version, row] as const));
  assert.equal(versions.get('1.0.0')?.sourcePublic, true);
  assert.equal(versions.get('1.1.0')?.sourcePublic, true);

  // A held extension hides public source from visitors but not owners.
  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/alpha/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Under review.' })
    .expect(200);
  await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/files`))
    .set(bearer(viewer.token))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/files`))
    .set(bearer(owner.token))
    .expect(200);
});

test('moderator source review marks are keyed by digest and shared across versions', async () => {
  const { admin, owner, viewer, ns } = await setup();
  await publishProject(app, ns, 'alpha', owner.token, {
    version: '1.1.0',
    code: '// alpha two',
    publicSource: true,
  });

  const listed = await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/files`))
    .expect(200);
  const digest = listed.body.digest;
  const second = await db.Versions.findFirst({
    where: { Namespace: ns, ExtensionId: 'alpha', Version: '1.1.0' },
  });
  await db.Versions.update({
    where: { Id: second.Id },
    data: { SourceDigest: digest },
  });

  await request(app).get(apiPath('/admin/source-reviews')).set(bearer(viewer.token)).expect(403);
  const pending = await request(app)
    .get(apiPath('/admin/source-reviews?status=pending'))
    .set(bearer(admin.token))
    .expect(200);
  assert.ok(pending.body.data.some((entry) => entry.digest === digest));

  await request(app)
    .post(apiPath(`/admin/source-reviews/${digest}`))
    .set(bearer(admin.token))
    .send({ status: 'reviewed', note: 'No risky calls.' })
    .expect(200);
  await request(app)
    .post(apiPath(`/admin/source-reviews/${digest}`))
    .set(bearer(admin.token))
    .send({ status: 'maybe' })
    .expect(422);

  const afterReview = await request(app)
    .get(apiPath('/admin/source-reviews?status=pending'))
    .set(bearer(admin.token))
    .expect(200);
  assert.ok(!afterReview.body.data.some((entry) => entry.digest === digest));
  const reviewed = await request(app)
    .get(apiPath('/admin/source-reviews?status=reviewed'))
    .set(bearer(admin.token))
    .expect(200);
  const mark = reviewed.body.data.find((entry) => entry.digest === digest);
  assert.equal(mark.status, 'reviewed');
  assert.equal(mark.note, 'No risky calls.');

  const detail = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .expect(200);
  for (const version of detail.body.versions) {
    assert.equal(version.sourceReview.status, 'reviewed');
    assert.ok(version.sourceReview.reviewedAt);
  }
  const files = await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0/source/files`))
    .expect(200);
  assert.equal(files.body.review.status, 'reviewed');

  const audit = await request(app)
    .get(apiPath('/admin/audit'))
    .set(bearer(admin.token))
    .expect(200);
  assert.ok(audit.body.data.some((entry) => entry.action === 'source.review'));
});

test('diffSourceFiles reports adds, removes, and modifications', () => {
  const files = diffSourceFiles(
    [
      { path: 'same.js', text: 'a\nb\n' },
      { path: 'gone.js', text: 'one\ntwo\n' },
      { path: 'edit.js', text: 'a\nb\nc\n' },
    ],
    [
      { path: 'same.js', text: 'a\nb\n' },
      { path: 'new.js', text: 'hello\n' },
      { path: 'edit.js', text: 'a\nB\nc\nd\n' },
    ],
  );
  const byPath = new Map(files.map((entry) => [entry.path, entry]));
  assert.equal(byPath.get('same.js'), undefined);
  const added = byPath.get('new.js');
  assert.ok(added);
  assert.equal(added.status, 'added');
  assert.equal(added.additions, 2);
  const removed = byPath.get('gone.js');
  assert.ok(removed);
  assert.equal(removed.status, 'removed');
  assert.equal(removed.deletions, 3);
  const modified = byPath.get('edit.js');
  assert.ok(modified);
  assert.equal(modified.status, 'modified');
  assert.equal(modified.additions, 2);
  assert.equal(modified.deletions, 1);
  assert.ok(modified.hunks);
  assert.ok(modified.hunks.length >= 1);
});
