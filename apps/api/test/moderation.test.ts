import { test, beforeAll as before, beforeEach, afterAll as after } from 'rstack/test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  FIXTURE_PASSWORD,
  approveVersion,
  apiPath,
  bearer,
  boot,
  publishProject,
  resetDb,
  signupAndAccept,
  uniqNs,
} from './helpers.ts';
import { makeMaintenanceJob } from '../src/maintenance.ts';

let app;
let db;
let config;
let blobs;

before(async () => {
  ({ app, db, config, blobs } = await boot());
});
beforeEach(resetDb);
after(async () => {
  await db.$disconnect();
});

async function adminAccount() {
  return signupAndAccept(app, uniqNs());
}

async function publishedExtension(adminToken) {
  const owner = await signupAndAccept(app, uniqNs());
  await publishProject(app, owner.user.namespace, 'hello', owner.token);
  await approveVersion(app, adminToken, owner.user.namespace, 'hello', '1.0.0');
  return owner;
}

test('holding an extension hides it from the public and blocks owner writes', async () => {
  const admin = await adminAccount();
  const owner = await publishedExtension(admin.token);
  const ns = owner.user.namespace;

  // Visible before the hold.
  await request(app)
    .get(apiPath(`/@${ns}/hello`))
    .expect(200);
  await request(app)
    .get(apiPath(`/extensions?namespace=${ns}`))
    .expect(200);
  const before = await request(app).get(apiPath(`/extensions?namespace=${ns}`));
  assert.equal(before.body.data.length, 1);
  await request(app)
    .get(apiPath(`/badge/@${ns}/hello`))
    .expect(200);

  const held = await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Malware report under review.' })
    .expect(200);
  assert.equal(held.body.held, true);
  assert.equal(held.body.reason, 'Malware report under review.');
  assert.equal(held.body.heldBy, admin.user.namespace);
  assert.equal(held.body.until, null);

  // Public reads disappear.
  await request(app)
    .get(apiPath(`/@${ns}/hello`))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/hello/versions`))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/hello/versions/1.0.0`))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/hello/versions/1.0.0/download`))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/hello/owners`))
    .expect(404);
  await request(app)
    .get(apiPath(`/@${ns}/hello/tags`))
    .expect(404);
  await request(app)
    .get(apiPath(`/badge/@${ns}/hello`))
    .expect(404);
  await request(app)
    .get(apiPath(`/badge/@${ns}/hello/version`))
    .expect(404);

  const listed = await request(app).get(apiPath(`/extensions?namespace=${ns}`));
  assert.equal(listed.body.data.length, 0);
  const searched = await request(app).get(apiPath('/extensions?q=Hello'));
  assert.equal(
    searched.body.data.some((e) => e.namespace === ns),
    false,
  );
  const feed = await request(app).get(apiPath('/feed.atom')).expect(200);
  assert.equal(feed.text.includes(`@${ns}/hello`), false);

  // Owner and admin still read it, and see why it is held.
  const ownerView = await request(app)
    .get(apiPath(`/@${ns}/hello`))
    .set(bearer(owner.token))
    .expect(200);
  assert.equal(ownerView.body.hold.reason, 'Malware report under review.');
  assert.equal(ownerView.body.hold.until, null);
  await request(app)
    .get(apiPath(`/@${ns}/hello/versions`))
    .set(bearer(owner.token))
    .expect(200);

  // Owner changes are refused while held.
  await publishProject(app, ns, 'hello', owner.token, { version: '2.0.0' }, 409);
  await request(app)
    .put(apiPath(`/@${ns}/hello/tags/beta`))
    .set(bearer(owner.token))
    .send({ version: '1.0.0' })
    .expect(409);
  await request(app)
    .put(apiPath(`/@${ns}/hello/owners/${uniqNs()}`))
    .set(bearer(owner.token))
    .expect(409);
  await request(app)
    .post(apiPath(`/@${ns}/hello/transfers`))
    .set(bearer(owner.token))
    .send({ to: admin.user.namespace })
    .expect(409);
  await request(app)
    .delete(apiPath(`/@${ns}/hello`))
    .set(bearer(owner.token))
    .expect(409);

  // Lifting the hold restores the public view.
  const released = await request(app)
    .delete(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(released.body.held, false);
  const after = await request(app)
    .get(apiPath(`/@${ns}/hello`))
    .expect(200);
  assert.equal(after.body.hold, undefined);
  await request(app)
    .get(apiPath(`/extensions?namespace=${ns}`))
    .expect(200);
  const listedAfter = await request(app).get(apiPath(`/extensions?namespace=${ns}`));
  assert.equal(listedAfter.body.data.length, 1);
});

test('hold validation and permissions', async () => {
  const admin = await adminAccount();
  const owner = await publishedExtension(admin.token);
  const ns = owner.user.namespace;

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(owner.token))
    .send({ reason: 'Not allowed.' })
    .expect(403);

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .send({ reason: '   ' })
    .expect(422);

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Later.', until: '2000-01-01T00:00:00.000Z' })
    .expect(422);

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/missing/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'No such extension.' })
    .expect(404);
});

test('an expired hold stops applying and the sweep clears it with an audit entry', async () => {
  const admin = await adminAccount();
  const owner = await publishedExtension(admin.token);
  const ns = owner.user.namespace;

  const future = new Date(Date.now() + 60_000).toISOString();
  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Temporary pause.', until: future })
    .expect(200);
  await request(app)
    .get(apiPath(`/@${ns}/hello`))
    .expect(404);

  // Move the expiry into the past without waiting for the clock.
  await db.Extensions.update({
    where: { Namespace_ExtensionId: { Namespace: ns, ExtensionId: 'hello' } },
    data: { HoldUntil: new Date(Date.now() - 1000) },
  });
  // Expiry is exact even before the maintenance sweep runs.
  const visible = await request(app)
    .get(apiPath(`/@${ns}/hello`))
    .expect(200);
  assert.equal(visible.body.hold, undefined);

  const job = makeMaintenanceJob({ db, config, blobs });
  await job.runOnce();

  const row = await db.Extensions.findUnique({
    where: { Namespace_ExtensionId: { Namespace: ns, ExtensionId: 'hello' } },
  });
  assert.equal(row.HeldAt, null);
  assert.equal(row.HoldReason, null);
  const audits = await db.AuditLog.findMany({
    where: { Action: 'extension.release', TargetNamespace: ns, TargetExtensionId: 'hello' },
  });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].Detail.expired, true);
  const ownerRow = await db.Users.findUnique({ where: { Namespace: ns } });
  const notifications = await db.Notifications.findMany({
    where: { UserId: ownerRow.Id, Kind: 'extension.released' },
  });
  assert.equal(notifications.length, 1);
});

test('an admin can yank a single release with a reason', async () => {
  const admin = await adminAccount();
  const owner = await publishedExtension(admin.token);
  const ns = owner.user.namespace;

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/versions/1.0.0/yank`))
    .set(bearer(admin.token))
    .send({})
    .expect(422);

  const yanked = await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/versions/1.0.0/yank`))
    .set(bearer(admin.token))
    .send({ reason: 'Broken build.' })
    .expect(200);
  assert.equal(yanked.body.status, 'yanked');

  const audits = await db.AuditLog.findMany({
    where: { Action: 'version.yank', TargetNamespace: ns, TargetExtensionId: 'hello' },
  });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].Detail.reason, 'Broken build.');
  assert.equal(audits[0].Detail.admin, true);
  const ownerRow = await db.Users.findUnique({ where: { Namespace: ns } });
  const notifications = await db.Notifications.findMany({
    where: { UserId: ownerRow.Id, Kind: 'version.yanked' },
  });
  assert.equal(notifications.length, 1);
});

test('suspending an account blocks sign-in and existing credentials until restored', async () => {
  const admin = await adminAccount();
  const target = await signupAndAccept(app, uniqNs());

  const token = await request(app)
    .post(apiPath('/tokens'))
    .set(bearer(target.token))
    .send({ name: 'ci', scopes: ['publish'] })
    .expect(201);

  const suspended = await request(app)
    .post(apiPath(`/admin/users/${target.user.namespace}/suspend`))
    .set(bearer(admin.token))
    .send({ reason: 'Repeated spam.' })
    .expect(200);
  assert.equal(suspended.body.suspended, true);

  // Existing session and automation token are rejected.
  await request(app).get(apiPath('/me')).set(bearer(target.token)).expect(401);
  await request(app).get(apiPath('/me')).set(bearer(token.body.token)).expect(401);

  // Signing in again is refused.
  const login = await request(app)
    .post(apiPath('/sessions'))
    .send({ namespace: target.user.namespace, password: FIXTURE_PASSWORD })
    .expect(403);
  assert.match(login.body.detail, /suspended/i);

  // The moderation list shows the suspended account.
  const overview = await request(app)
    .get(apiPath('/admin/moderation'))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(
    overview.body.suspended.some((row) => row.namespace === target.user.namespace),
    true,
  );

  await request(app)
    .delete(apiPath(`/admin/users/${target.user.namespace}/suspend`))
    .set(bearer(admin.token))
    .expect(200);

  const restored = await request(app)
    .post(apiPath('/sessions'))
    .send({ namespace: target.user.namespace, password: FIXTURE_PASSWORD })
    .expect(201);
  assert.equal(restored.body.user.namespace, target.user.namespace);
});

test('suspension edge cases: self, admins, and non-admin callers', async () => {
  const admin = await adminAccount();
  const second = await signupAndAccept(app, uniqNs());
  const other = await signupAndAccept(app, uniqNs());

  await request(app)
    .post(apiPath(`/admin/users/${admin.user.namespace}/suspend`))
    .set(bearer(admin.token))
    .send({ reason: 'Self.' })
    .expect(403);

  await request(app)
    .post(apiPath(`/admin/users/${other.user.namespace}/suspend`))
    .set(bearer(second.token))
    .send({ reason: 'Nope.' })
    .expect(403);

  // Promote the second account, then try to suspend an admin.
  const profile = await request(app)
    .get(apiPath(`/users/${second.user.namespace}`))
    .set(bearer(admin.token))
    .expect(200);
  await request(app)
    .patch(apiPath(`/users/${second.user.namespace}`))
    .set(bearer(admin.token))
    .set('If-Match', profile.headers.etag)
    .send({ role: 'admin' })
    .expect(200);
  await request(app)
    .post(apiPath(`/admin/users/${second.user.namespace}/suspend`))
    .set(bearer(admin.token))
    .send({ reason: 'Admin.' })
    .expect(409);
});

test('moderation overview lists held extensions and clears after release', async () => {
  const admin = await adminAccount();
  const owner = await publishedExtension(admin.token);
  const ns = owner.user.namespace;

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Check.' })
    .expect(200);

  const overview = await request(app)
    .get(apiPath('/admin/moderation'))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(overview.body.held.length, 1);
  assert.equal(overview.body.held[0].namespace, ns);
  assert.equal(overview.body.held[0].id, 'hello');
  assert.equal(overview.body.held[0].name, 'hello');
  assert.equal(overview.body.held[0].reason, 'Check.');

  await request(app)
    .delete(apiPath(`/admin/extensions/${ns}/hello/hold`))
    .set(bearer(admin.token))
    .expect(200);
  const after = await request(app)
    .get(apiPath('/admin/moderation'))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(after.body.held.length, 0);
});
