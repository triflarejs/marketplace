import { test, beforeAll as before, beforeEach, afterAll as after } from 'rstack/test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  apiPath,
  approveVersion,
  bearer,
  boot,
  projectTarball,
  publishProject,
  resetDb,
  signupAndAccept,
  uniqNs,
} from './helpers.ts';

let app;
before(async () => {
  ({ app } = await boot());
});
beforeEach(resetDb);
after(async () => {
  await (await boot()).db.$disconnect();
});

async function publishWithTag(ns, id, token, opts, tag) {
  const buffer = await projectTarball({ id, ...opts });
  return request(app)
    .post(apiPath(`/@${ns}/${id}/versions?tag=${encodeURIComponent(tag)}`))
    .set(bearer(token))
    .set('Content-Type', 'application/gzip')
    .send(buffer);
}

test('published metadata is returned and used by the listing filters', async () => {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;

  const first = await publishProject(app, ns, 'meta', owner.token, {
    category: 'utility',
    tags: ['blocks', 'math'],
    targets: ['turbowarp', 'penguinmod'],
    changelog: 'First release.',
  });
  assert.equal(first.status, 201);
  assert.equal(first.body.changelog, 'First release.');
  await approveVersion(app, admin.token, ns, 'meta', '1.0.0');
  await publishProject(app, ns, 'plain', owner.token, { category: 'audio', tags: ['music'] });

  const detail = await request(app)
    .get(apiPath(`/@${ns}/meta`))
    .expect(200);
  assert.equal(detail.body.category, 'utility');
  assert.deepEqual(detail.body.tags, ['blocks', 'math']);
  assert.deepEqual(detail.body.targets, ['turbowarp', 'penguinmod']);
  assert.equal(detail.body.versions[0].changelog, 'First release.');

  const categories = await request(app).get(apiPath('/extensions?category=utility')).expect(200);
  assert.deepEqual(
    categories.body.data.map((e) => e.id),
    ['meta'],
  );
  assert.equal(categories.body.data[0].category, 'utility');
  assert.deepEqual(categories.body.data[0].tags, ['blocks', 'math']);
  assert.deepEqual(categories.body.data[0].targets, ['turbowarp', 'penguinmod']);

  const byTag = await request(app).get(apiPath('/extensions?tag=MATH')).expect(200);
  assert.deepEqual(
    byTag.body.data.map((e) => e.id),
    ['meta'],
  );

  const byTarget = await request(app).get(apiPath('/extensions?target=turbowarp')).expect(200);
  assert.deepEqual(byTarget.body.data.map((e) => e.id).sort(), ['meta', 'plain']);
  const penguin = await request(app).get(apiPath('/extensions?target=penguinmod')).expect(200);
  assert.deepEqual(penguin.body.data.map((e) => e.id).sort(), ['meta', 'plain']);
  // `plain` declares no targets, which means all editors; `meta` does not list MistWarp.
  const mistwarp = await request(app).get(apiPath('/extensions?target=mistwarp')).expect(200);
  assert.deepEqual(
    mistwarp.body.data.map((e) => e.id),
    ['plain'],
  );

  const search = await request(app).get(apiPath('/extensions?q=math')).expect(200);
  assert.deepEqual(
    search.body.data.map((e) => e.id),
    ['meta'],
  );

  await request(app).get(apiPath('/extensions?category=games')).expect(400);
  await request(app).get(apiPath('/extensions?target=unknown')).expect(400);
  await request(app).get(apiPath('/extensions?tag=Bad Tag')).expect(400);
});

test('meta lists categories, targets, and popular tags', async () => {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;
  await publishProject(app, ns, 'tagged', owner.token, { tags: ['math', 'blocks'] });
  await approveVersion(app, admin.token, ns, 'tagged', '1.0.0');

  const meta = await request(app).get(apiPath('/meta')).expect(200);
  assert.ok(meta.body.categories.includes('utility'));
  assert.ok(meta.body.targets.includes('mistwarp'));
  assert.deepEqual(meta.body.tags.map((entry) => entry.tag).sort(), ['blocks', 'math']);
  assert.equal(meta.body.tags.find((entry) => entry.tag === 'math').count, 1);
});

test('the tag query sets a dist-tag now or when a held release is approved', async () => {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;

  const held = await publishWithTag(ns, 'first', owner.token, { version: '1.0.0' }, 'beta');
  assert.equal(held.status, 201);
  assert.equal(held.body.status, 'pending');
  // The requested tag is not applied while the release waits for review, so
  // there are no dist-tags to list yet.
  await request(app)
    .get(apiPath(`/@${ns}/first/tags`))
    .expect(404);

  await approveVersion(app, admin.token, ns, 'first', '1.0.0');
  const tags = await request(app)
    .get(apiPath(`/@${ns}/first/tags`))
    .expect(200);
  assert.deepEqual(tags.body, { beta: '1.0.0' });

  const live = await publishWithTag(ns, 'first', owner.token, { version: '1.1.0' }, 'stable');
  assert.equal(live.status, 201);
  assert.equal(live.body.status, 'published');
  const nextTags = await request(app)
    .get(apiPath(`/@${ns}/first/tags`))
    .expect(200);
  assert.deepEqual(nextTags.body, { beta: '1.0.0', stable: '1.1.0' });

  const reserved = await publishWithTag(ns, 'first', owner.token, { version: '1.2.0' }, 'latest');
  assert.equal(reserved.status, 422);
});

test('a rejected release does not keep a pending tag', async () => {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;

  const held = await publishWithTag(ns, 'rejectme', owner.token, { version: '1.0.0' }, 'beta');
  assert.equal(held.status, 201);
  await request(app)
    .patch(apiPath(`/@${ns}/rejectme/versions/1.0.0`))
    .set('If-Match', '*')
    .set(bearer(admin.token))
    .send({ status: 'rejected', reason: 'Needs changes.' })
    .expect(200);
  await request(app)
    .get(apiPath(`/@${ns}/rejectme/tags`))
    .expect(404);
});
