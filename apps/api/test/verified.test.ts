import { test, beforeAll as before, beforeEach, afterAll as after } from 'rstack/test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { apiPath, bearer, boot, resetDb, signupAndAccept, uniqNs } from './helpers.ts';

let app;

before(async () => {
  ({ app } = await boot());
});
beforeEach(resetDb);
after(async () => {
  await (await boot()).db.$disconnect();
});

test('only admins can verify accounts and organizations, and the mark is public', async () => {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const viewer = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;
  const orgNs = uniqNs();
  await request(app)
    .post(apiPath('/orgs'))
    .set(bearer(owner.token))
    .send({ namespace: orgNs, displayName: 'Verified Org' })
    .expect(201);

  const before = await request(app)
    .get(apiPath(`/users/${ns}`))
    .expect(200);
  assert.equal(before.body.verified, false);
  const orgBefore = await request(app)
    .get(apiPath(`/orgs/${orgNs}`))
    .expect(200);
  assert.equal(orgBefore.body.verified, false);

  await request(app)
    .post(apiPath(`/admin/users/${ns}/verify`))
    .set(bearer(viewer.token))
    .expect(403);
  const marked = await request(app)
    .post(apiPath(`/admin/users/${ns}/verify`))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(marked.body.namespace, ns);
  assert.equal(marked.body.verified, true);

  const afterMark = await request(app)
    .get(apiPath(`/users/${ns}`))
    .expect(200);
  assert.equal(afterMark.body.verified, true);
  const asOwner = await request(app)
    .get(apiPath(`/users/${ns}`))
    .set(bearer(owner.token))
    .expect(200);
  assert.equal(asOwner.body.verified, true);

  const orgMarked = await request(app)
    .post(apiPath(`/admin/users/${orgNs}/verify`))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(orgMarked.body.verified, true);
  const orgAfter = await request(app)
    .get(apiPath(`/orgs/${orgNs}`))
    .expect(200);
  assert.equal(orgAfter.body.verified, true);

  await request(app)
    .delete(apiPath(`/admin/users/${ns}/verify`))
    .set(bearer(viewer.token))
    .expect(403);
  await request(app)
    .delete(apiPath(`/admin/users/${ns}/verify`))
    .set(bearer(admin.token))
    .expect(200);
  const removed = await request(app)
    .get(apiPath(`/users/${ns}`))
    .expect(200);
  assert.equal(removed.body.verified, false);

  await request(app)
    .post(apiPath('/admin/users/no-such-namespace/verify'))
    .set(bearer(admin.token))
    .expect(404);
});
