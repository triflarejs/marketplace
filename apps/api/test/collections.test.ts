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
  const ns = owner.user.namespace;
  await publishProject(app, ns, 'alpha', owner.token, { code: '// alpha' });
  await approveVersion(app, admin.token, ns, 'alpha', '1.0.0');
  await publishProject(app, ns, 'beta', owner.token, { code: '// beta' });
  return { admin, owner, viewer, ns };
}

const createCollection = (token, body) =>
  request(app).post(apiPath('/collections')).set(bearer(token)).send(body);

const getCollection = (ns, slug, token = undefined) => {
  const req = request(app).get(apiPath(`/collections/${ns}/${slug}`));
  return token ? req.set(bearer(token)) : req;
};

test('collections support CRUD, ordering, and visibility', async () => {
  const { owner, viewer, ns } = await setup();

  await request(app).post(apiPath('/collections')).send({ title: 'No auth' }).expect(401);
  const created = await createCollection(owner.token, {
    title: 'Starter Kit',
    description: 'Good first installs.',
  }).expect(201);
  assert.equal(created.body.slug, 'starter-kit');
  assert.equal(created.body.namespace, ns);
  assert.equal(created.body.visibility, 'public');
  assert.equal(created.body.canEdit, true);
  assert.equal(created.headers.location, apiPath(`/collections/${ns}/starter-kit`));

  const secret = await createCollection(owner.token, {
    title: 'Secret',
    slug: 'secret',
    visibility: 'private',
  }).expect(201);
  assert.equal(secret.body.visibility, 'private');
  await getCollection(ns, 'secret', viewer.token).expect(404);
  await getCollection(ns, 'secret', owner.token).expect(200);
  const hidden = await createCollection(owner.token, {
    title: 'Hidden',
    slug: 'hidden',
    visibility: 'unlisted',
  }).expect(201);
  assert.equal(hidden.body.visibility, 'unlisted');
  await getCollection(ns, 'hidden', viewer.token).expect(200);

  await createCollection(owner.token, { title: 'Another', slug: 'starter-kit' }).expect(409);
  await createCollection(owner.token, { title: 'Saved', slug: 'saved' }).expect(422);
  await createCollection(owner.token, { title: '' }).expect(422);
  await createCollection(owner.token, { title: 'Bad visibility', visibility: 'open' }).expect(422);

  const listed = await request(app).get(apiPath('/collections')).expect(200);
  assert.deepEqual(
    listed.body.data.map((c) => c.slug),
    ['starter-kit'],
  );
  const byOwner = await request(app)
    .get(apiPath(`/users/${ns}/collections`))
    .expect(200);
  assert.deepEqual(
    byOwner.body.data.map((c) => c.slug),
    ['starter-kit'],
  );

  // Items: add, idempotent duplicate, reject bad address, resolve to summaries.
  await request(app)
    .post(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(viewer.token))
    .send({ extension: `@${ns}/alpha` })
    .expect(403);
  const added = await request(app)
    .post(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ extension: `@${ns}/alpha` })
    .expect(201);
  assert.deepEqual(
    added.body.items.map((i) => i.extension.id),
    ['alpha'],
  );
  await request(app)
    .post(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ extension: `${ns}/alpha`, note: 'Start here' })
    .expect(200);
  await request(app)
    .post(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ extension: `@${ns}/beta` })
    .expect(201);
  await request(app)
    .post(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ extension: 'not-an-address' })
    .expect(422);
  await request(app)
    .post(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ extension: '@nobody/missing' })
    .expect(404);

  const detail = await getCollection(ns, 'starter-kit').expect(200);
  assert.equal(detail.body.itemCount, 2);
  assert.equal(detail.body.canEdit, false);
  assert.deepEqual(
    detail.body.items.map((i) => i.extension.id),
    ['alpha', 'beta'],
  );
  assert.equal(detail.body.items[0].extension.namespace, ns);
  assert.equal(detail.body.items[0].note, 'Start here');

  // Reorder requires the whole current set.
  await request(app)
    .put(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ items: [`@${ns}/beta`] })
    .expect(422);
  const reordered = await request(app)
    .put(apiPath(`/collections/${ns}/starter-kit/items`))
    .set(bearer(owner.token))
    .send({ items: [`${ns}/beta`, `${ns}/alpha`] })
    .expect(200);
  assert.deepEqual(
    reordered.body.items.map((i) => i.extension.id),
    ['beta', 'alpha'],
  );

  await request(app)
    .delete(apiPath(`/collections/${ns}/starter-kit/items/${ns}/alpha`))
    .set(bearer(owner.token))
    .expect(204);
  await request(app)
    .delete(apiPath(`/collections/${ns}/starter-kit/items/${ns}/alpha`))
    .set(bearer(owner.token))
    .expect(404);
  const afterRemove = await getCollection(ns, 'starter-kit').expect(200);
  assert.deepEqual(
    afterRemove.body.items.map((i) => i.extension.id),
    ['beta'],
  );

  const patched = await request(app)
    .patch(apiPath(`/collections/${ns}/starter-kit`))
    .set(bearer(owner.token))
    .send({ title: 'Getting started', visibility: 'unlisted' })
    .expect(200);
  assert.equal(patched.body.title, 'Getting started');
  assert.equal(patched.body.visibility, 'unlisted');

  await request(app)
    .delete(apiPath(`/collections/${ns}/starter-kit`))
    .set(bearer(viewer.token))
    .expect(403);
  await request(app)
    .delete(apiPath(`/collections/${ns}/starter-kit`))
    .set(bearer(owner.token))
    .expect(204);
  await getCollection(ns, 'starter-kit', owner.token).expect(404);
});

test('organization owners manage collections under the organization namespace', async () => {
  const { owner, viewer } = await setup();
  const orgNs = uniqNs();
  await request(app)
    .post(apiPath('/orgs'))
    .set(bearer(owner.token))
    .send({ namespace: orgNs, displayName: 'Workshop' })
    .expect(201);
  const created = await createCollection(owner.token, {
    namespace: orgNs,
    title: 'Org picks',
  }).expect(201);
  assert.equal(created.body.namespace, orgNs);

  await createCollection(viewer.token, { namespace: orgNs, title: 'Nope' }).expect(403);
  await request(app)
    .patch(apiPath(`/collections/${orgNs}/org-picks`))
    .set(bearer(owner.token))
    .send({ title: 'Workshop picks' })
    .expect(200);
  const listed = await request(app)
    .get(apiPath(`/orgs/${orgNs}/collections`))
    .expect(200);
  assert.deepEqual(
    listed.body.data.map((c) => c.slug),
    ['org-picks'],
  );
});

test('collection items follow transfers and hide unavailable extensions publicly', async () => {
  const { admin, owner, viewer, ns } = await setup();
  const recipient = await signupAndAccept(app, uniqNs());
  const recipientNs = recipient.user.namespace;

  await createCollection(owner.token, { title: 'Moves', slug: 'moves' }).expect(201);
  await request(app)
    .post(apiPath(`/collections/${ns}/moves/items`))
    .set(bearer(owner.token))
    .send({ extension: `@${ns}/alpha` })
    .expect(201);

  await request(app)
    .post(apiPath(`/@${ns}/alpha/transfers`))
    .set(bearer(owner.token))
    .send({ to: recipientNs })
    .expect(201);
  await request(app)
    .post(apiPath(`/@${ns}/alpha/transfers/${recipientNs}/accept`))
    .set(bearer(recipient.token))
    .expect(200);

  const moved = await getCollection(ns, 'moves', viewer.token).expect(200);
  assert.equal(moved.body.items.length, 1);
  assert.equal(moved.body.items[0].extension.namespace, recipientNs);
  assert.equal(moved.body.items[0].extension.id, 'alpha');

  // A hold hides the item from public view; the owner sees a removed placeholder.
  await request(app)
    .post(apiPath(`/admin/extensions/${recipientNs}/alpha/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Under review.' })
    .expect(200);
  const publicView = await getCollection(ns, 'moves', viewer.token).expect(200);
  assert.equal(publicView.body.items.length, 0);
  assert.equal(publicView.body.itemCount, 0);
  const ownerView = await getCollection(ns, 'moves', owner.token).expect(200);
  assert.equal(ownerView.body.items[0].removed, true);
  assert.equal(ownerView.body.items[0].namespace, recipientNs);
  await request(app)
    .delete(apiPath(`/admin/extensions/${recipientNs}/alpha/hold`))
    .set(bearer(admin.token))
    .expect(200);

  // Deleting the extension removes the item row through the cascade.
  await request(app)
    .delete(apiPath(`/@${recipientNs}/alpha`))
    .set(bearer(recipient.token))
    .expect(204);
  const afterDelete = await getCollection(ns, 'moves', owner.token).expect(200);
  assert.equal(afterDelete.body.items.length, 0);
});

test('saved upload creates a private collection lazily and stays idempotent', async () => {
  const { owner, viewer, ns } = await setup();

  const first = await request(app)
    .post(apiPath('/me/collections/saved/items'))
    .set(bearer(owner.token))
    .send({ extensions: [`@${ns}/alpha`, '@nobody/missing', 'bad'] })
    .expect(200);
  assert.equal(first.body.slug, 'saved');
  assert.equal(first.body.visibility, 'private');
  assert.deepEqual(
    first.body.items.map((i) => i.extension.id),
    ['alpha'],
  );

  const second = await request(app)
    .post(apiPath('/me/collections/saved/items'))
    .set(bearer(owner.token))
    .send({ extensions: [`${ns}/alpha`, `@${ns}/beta`] })
    .expect(200);
  assert.deepEqual(
    second.body.items.map((i) => i.extension.id),
    ['alpha', 'beta'],
  );

  await getCollection(ns, 'saved', viewer.token).expect(404);
  await request(app)
    .get(apiPath('/collections'))
    .expect(200)
    .then((r) => {
      assert.equal(r.body.data.length, 0);
    });
  await request(app)
    .post(apiPath('/me/collections/saved/items'))
    .send({ extensions: [] })
    .expect(401);
  const mine = await request(app)
    .get(apiPath('/collections?mine=true'))
    .set(bearer(owner.token))
    .expect(200);
  assert.deepEqual(
    mine.body.data.map((c) => c.slug),
    ['saved'],
  );
  await request(app)
    .delete(apiPath(`/collections/${ns}/saved/items/${ns}/alpha`))
    .set(bearer(owner.token))
    .expect(204);
  const afterRemove = await getCollection(ns, 'saved', owner.token).expect(200);
  assert.deepEqual(
    afterRemove.body.items.map((i) => i.extension.id),
    ['beta'],
  );
});

test('admins feature public collections and list them for the picker', async () => {
  const { admin, owner, viewer, ns } = await setup();
  await createCollection(owner.token, { title: 'Featured picks' }).expect(201);
  await createCollection(owner.token, {
    title: 'Private picks',
    slug: 'secret',
    visibility: 'private',
  }).expect(201);

  await request(app)
    .post(apiPath(`/admin/collections/${ns}/featured-picks/feature`))
    .set(bearer(owner.token))
    .send({ featured: true })
    .expect(403);
  const featured = await request(app)
    .post(apiPath(`/admin/collections/${ns}/featured-picks/feature`))
    .set(bearer(admin.token))
    .send({ featured: true })
    .expect(200);
  assert.equal(featured.body.featured, true);
  await request(app)
    .post(apiPath(`/admin/collections/${ns}/secret/feature`))
    .set(bearer(admin.token))
    .send({ featured: true })
    .expect(409);

  const home = await request(app).get(apiPath('/collections?featured=true')).expect(200);
  assert.deepEqual(
    home.body.data.map((c) => c.slug),
    ['featured-picks'],
  );
  const unlisted = await request(app).get(apiPath('/collections')).expect(200);
  assert.ok(unlisted.body.data.some((c) => c.slug === 'featured-picks'));
  assert.ok(!unlisted.body.data.some((c) => c.slug === 'secret'));

  const picker = await request(app)
    .get(apiPath('/admin/collections?query=private'))
    .set(bearer(admin.token))
    .expect(200);
  assert.deepEqual(
    picker.body.data.map((c) => c.slug),
    ['secret'],
  );
  await request(app)
    .post(apiPath(`/admin/collections/${ns}/featured-picks/feature`))
    .set(bearer(admin.token))
    .send({ featured: false })
    .expect(200);
  const empty = await request(app).get(apiPath('/collections?featured=true')).expect(200);
  assert.equal(empty.body.data.length, 0);
  await request(app).get(apiPath('/admin/collections')).set(bearer(viewer.token)).expect(403);
});

test('account rename leaves collections with the organization that keeps the old namespace', async () => {
  const { owner, viewer } = await setup();
  const oldNs = owner.user.namespace;
  const newNs = uniqNs();
  await createCollection(owner.token, { title: 'Before rename' }).expect(201);
  const current = await request(app)
    .get(apiPath(`/users/${oldNs}`))
    .set(bearer(owner.token))
    .expect(200);
  await request(app)
    .patch(apiPath(`/users/${oldNs}`))
    .set(bearer(owner.token))
    .set('If-Match', current.headers.etag)
    .send({ namespace: newNs })
    .expect(200);

  const listed = await request(app)
    .get(apiPath(`/orgs/${oldNs}/collections`))
    .expect(200);
  assert.deepEqual(
    listed.body.data.map((c) => c.slug),
    ['before-rename'],
  );
  await getCollection(oldNs, 'before-rename', viewer.token).expect(200);
  await request(app)
    .get(apiPath(`/users/${newNs}/collections`))
    .expect(200)
    .then((r) => {
      assert.equal(r.body.data.length, 0);
    });
});
