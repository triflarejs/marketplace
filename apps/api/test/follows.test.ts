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

let app;

before(async () => {
  ({ app } = await boot());
});
beforeEach(resetDb);
after(async () => {
  await (await boot()).db.$disconnect();
});

async function setup() {
  const admin = await signupAndAccept(app, uniqNs());
  const owner = await signupAndAccept(app, uniqNs());
  const viewer = await signupAndAccept(app, uniqNs());
  const viewer2 = await signupAndAccept(app, uniqNs());
  const ns = owner.user.namespace;
  await publishProject(app, ns, 'alpha', owner.token, { code: '// alpha' });
  await approveVersion(app, admin.token, ns, 'alpha', '1.0.0');
  return { admin, owner, viewer, viewer2, ns };
}

const follow = (token, target) => request(app).post(apiPath(target)).set(bearer(token));
const unfollow = (token, target) => request(app).delete(apiPath(target)).set(bearer(token));

const notifications = async (token) =>
  (await request(app).get(apiPath('/notifications')).set(bearer(token)).expect(200)).body.data;

test('follow and unfollow work for extensions and authors and appear on reads', async () => {
  const { owner, viewer, viewer2, ns } = await setup();

  await request(app)
    .post(apiPath(`/@${ns}/alpha/follow`))
    .send({})
    .expect(401);

  const first = await follow(viewer.token, `/@${ns}/alpha/follow`).expect(200);
  assert.deepEqual(first.body, { following: true, followers: 1 });
  const again = await follow(viewer.token, `/@${ns}/alpha/follow`).expect(200);
  assert.deepEqual(again.body, { following: true, followers: 1 });

  const anon = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .expect(200);
  assert.equal(anon.body.followers, 1);
  assert.equal(anon.body.viewer, undefined);
  const asViewer = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .set(bearer(viewer.token))
    .expect(200);
  assert.equal(asViewer.body.followers, 1);
  assert.deepEqual(asViewer.body.viewer, { following: true });
  const asOther = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .set(bearer(viewer2.token))
    .expect(200);
  assert.deepEqual(asOther.body.viewer, { following: false });

  const count = await request(app)
    .get(apiPath(`/@${ns}/alpha/followers`))
    .expect(200);
  assert.deepEqual(count.body, { followers: 1 });

  // Following yourself is allowed and counts like any other follow.
  const self = await follow(owner.token, `/users/${ns}/follow`).expect(200);
  assert.equal(self.body.following, true);
  const authorFollow = await follow(viewer2.token, `/users/${ns}/follow`).expect(200);
  assert.equal(authorFollow.body.followers, 2);

  const author = await request(app)
    .get(apiPath(`/users/${ns}`))
    .set(bearer(viewer2.token))
    .expect(200);
  assert.equal(author.body.followers, 2);
  assert.deepEqual(author.body.viewer, { following: true });

  const viewerList = await request(app)
    .get(apiPath('/me/follows'))
    .set(bearer(viewer.token))
    .expect(200);
  assert.equal(viewerList.body.data.length, 1);
  assert.equal(viewerList.body.data[0].kind, 'extension');
  assert.equal(viewerList.body.data[0].target.namespace, ns);
  assert.equal(viewerList.body.data[0].target.id, 'alpha');
  assert.equal(viewerList.body.data[0].target.version, '1.0.0');

  const viewer2List = await request(app)
    .get(apiPath('/me/follows'))
    .set(bearer(viewer2.token))
    .expect(200);
  assert.equal(viewer2List.body.data.length, 1);
  assert.equal(viewer2List.body.data[0].kind, 'user');
  assert.equal(viewer2List.body.data[0].target.namespace, ns);

  const stopped = await unfollow(viewer.token, `/@${ns}/alpha/follow`).expect(200);
  assert.deepEqual(stopped.body, { following: false, followers: 0 });
  const afterStop = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .set(bearer(viewer.token))
    .expect(200);
  assert.deepEqual(afterStop.body.viewer, { following: false });
});

test('release notifications reach extension and author followers once, and rejections do not notify', async () => {
  const { admin, owner, viewer, viewer2, ns } = await setup();

  await follow(viewer.token, `/@${ns}/alpha/follow`).expect(200);
  await follow(admin.token, `/users/${ns}/follow`).expect(200);
  await follow(viewer2.token, `/@${ns}/alpha/follow`).expect(200);
  await follow(viewer2.token, `/users/${ns}/follow`).expect(200);
  await follow(owner.token, `/@${ns}/alpha/follow`).expect(200);

  await publishProject(app, ns, 'alpha', owner.token, {
    version: '1.1.0',
    code: '// alpha 1.1.0',
  });

  for (const account of [viewer, admin, viewer2]) {
    const rows = (await notifications(account.token)).filter(
      (row) => row.kind === 'extension.release',
    );
    assert.equal(rows.length, 1, `one release row for ${account.user.namespace}`);
    assert.equal(rows[0].payload.namespace, ns);
    assert.equal(rows[0].payload.id, 'alpha');
    assert.equal(rows[0].payload.version, '1.1.0');
  }
  const ownerRows = (await notifications(owner.token)).filter(
    (row) => row.kind === 'extension.release',
  );
  assert.equal(ownerRows.length, 0);

  // A pending first release waits for a moderator and sends nothing on reject.
  const pendingOwner = await signupAndAccept(app, uniqNs());
  await publishProject(app, pendingOwner.user.namespace, 'beta', pendingOwner.token, {
    name: 'Beta',
    code: '// beta',
  });
  await follow(viewer.token, `/@${pendingOwner.user.namespace}/beta/follow`).expect(200);

  const pending = await request(app)
    .get(apiPath(`/@${pendingOwner.user.namespace}/beta/versions/1.0.0`))
    .set(bearer(admin.token))
    .expect(200);
  await request(app)
    .patch(apiPath(`/@${pendingOwner.user.namespace}/beta/versions/1.0.0`))
    .set(bearer(admin.token))
    .set('If-Match', pending.headers.etag)
    .send({ status: 'rejected', reason: 'No.' })
    .expect(200);
  const betaRows = (await notifications(viewer.token)).filter(
    (row) => row.payload.id === 'beta' && row.kind === 'extension.release',
  );
  assert.equal(betaRows.length, 0);
});

test('deprecation, yank, and advisory notify followers', async () => {
  const { admin, owner, viewer, ns } = await setup();
  await follow(viewer.token, `/@${ns}/alpha/follow`).expect(200);

  const version = await request(app)
    .get(apiPath(`/@${ns}/alpha/versions/1.0.0`))
    .set(bearer(owner.token))
    .expect(200);
  await request(app)
    .patch(apiPath(`/@${ns}/alpha/versions/1.0.0`))
    .set(bearer(owner.token))
    .set('If-Match', version.headers.etag)
    .send({ deprecationMessage: 'Use alpha 1.1.0 instead.' })
    .expect(200);

  await request(app)
    .delete(apiPath(`/@${ns}/alpha/versions/1.0.0`))
    .set(bearer(owner.token))
    .expect(204);

  await publishProject(app, ns, 'alpha', owner.token, {
    version: '1.1.0',
    code: '// alpha 1.1.0',
  });
  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/alpha/versions/1.1.0/yank`))
    .set(bearer(admin.token))
    .send({ reason: 'Broken build.' })
    .expect(200);

  const advisory = await request(app)
    .post(apiPath(`/admin/extensions/${ns}/alpha/advisory`))
    .set(bearer(admin.token))
    .send({ message: 'Rotate your keys now.' })
    .expect(200);
  assert.equal(advisory.body.notified, 1);

  const rows = await notifications(viewer.token);
  assert.ok(
    rows.some((row) => row.kind === 'extension.deprecated' && row.payload.version === '1.0.0'),
  );
  assert.ok(rows.some((row) => row.kind === 'extension.yanked' && row.payload.version === '1.0.0'));
  assert.ok(rows.some((row) => row.kind === 'extension.yanked' && row.payload.version === '1.1.0'));
  const advisoryRow = rows.find((row) => row.kind === 'extension.advisory');
  assert.ok(advisoryRow);
  assert.equal(advisoryRow.payload.advisory, 'Rotate your keys now.');
});

test('a transfer keeps followers and deletion clears them', async () => {
  const { owner, viewer, ns } = await setup();
  const recipient = await signupAndAccept(app, uniqNs());
  await follow(viewer.token, `/@${ns}/alpha/follow`).expect(200);

  await request(app)
    .post(apiPath(`/@${ns}/alpha/transfers`))
    .set(bearer(owner.token))
    .send({ to: recipient.user.namespace })
    .expect(201);
  await request(app)
    .post(apiPath(`/@${ns}/alpha/transfers/${recipient.user.namespace}/accept`))
    .set(bearer(recipient.token))
    .expect(200);

  const moved = await request(app)
    .get(apiPath(`/@${recipient.user.namespace}/alpha`))
    .expect(200);
  assert.equal(moved.body.followers, 1);
  const list = await request(app).get(apiPath('/me/follows')).set(bearer(viewer.token)).expect(200);
  assert.equal(list.body.data[0].target.namespace, recipient.user.namespace);

  await request(app)
    .delete(apiPath(`/@${recipient.user.namespace}/alpha`))
    .set(bearer(recipient.token))
    .expect(204);
  const afterDelete = await request(app)
    .get(apiPath('/me/follows'))
    .set(bearer(viewer.token))
    .expect(200);
  assert.equal(afterDelete.body.data.length, 0);
});
