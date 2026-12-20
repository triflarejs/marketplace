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

const review = (token, ns, id, body) =>
  request(app)
    .post(apiPath(`/@${ns}/${id}/reviews`))
    .set(bearer(token))
    .send(body);

test('reviews are one per account, owners are refused, and ratings update', async () => {
  const { admin, owner, viewer, viewer2, ns } = await setup();
  const ownerAuth = bearer(owner.token);

  await review(viewer.token, ns, 'alpha', { rating: 5 }).expect(201);
  await request(app)
    .post(apiPath(`/@${ns}/alpha/reviews`))
    .send({ rating: 5 })
    .expect(401);
  await request(app)
    .post(apiPath(`/@${ns}/alpha/reviews`))
    .set(ownerAuth)
    .send({ rating: 5 })
    .expect(403);
  await review(viewer.token, ns, 'alpha', { rating: 0 }).expect(422);
  await review(viewer.token, ns, 'alpha', { rating: 3, body: 'x'.repeat(2001) }).expect(422);

  const updated = await review(viewer.token, ns, 'alpha', {
    rating: 3,
    body: 'Useful but rough.',
  }).expect(200);
  assert.equal(updated.body.rating, 3);
  assert.equal(updated.body.mine, true);
  assert.equal(updated.body.author.namespace, viewer.user.namespace);
  assert.equal(updated.body.extension.namespace, ns);
  assert.equal(updated.body.extension.id, 'alpha');

  await review(viewer2.token, ns, 'alpha', { rating: 5, body: 'Great.' }).expect(201);

  const detail = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .expect(200);
  assert.deepEqual(detail.body.rating, { average: 4, count: 2 });

  const listed = await request(app)
    .get(apiPath(`/@${ns}/alpha/reviews`))
    .expect(200);
  assert.equal(listed.body.data.length, 2);
  assert.deepEqual(listed.body.summary, { average: 4, count: 2 });
  assert.equal(listed.body.viewerReview, null);
  const viewerList = await request(app)
    .get(apiPath(`/@${ns}/alpha/reviews`))
    .set(bearer(viewer.token))
    .expect(200);
  assert.equal(viewerList.body.viewerReview.rating, 3);

  // Hidden reviews leave the public list and the average.
  await request(app)
    .patch(apiPath(`/admin/reviews/${updated.body.id}`))
    .set(bearer(viewer.token))
    .send({ hidden: true })
    .expect(403);
  const hidden = await request(app)
    .patch(apiPath(`/admin/reviews/${updated.body.id}`))
    .set(bearer(admin.token))
    .send({ hidden: true })
    .expect(200);
  assert.equal(hidden.body.hidden, true);
  const afterHide = await request(app)
    .get(apiPath(`/@${ns}/alpha/reviews`))
    .expect(200);
  assert.equal(afterHide.body.data.length, 1);
  assert.deepEqual(afterHide.body.summary, { average: 5, count: 1 });
  const detailAfterHide = await request(app)
    .get(apiPath(`/@${ns}/alpha`))
    .expect(200);
  assert.deepEqual(detailAfterHide.body.rating, { average: 5, count: 1 });
  const adminList = await request(app)
    .get(apiPath('/admin/reviews?hidden=true'))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(adminList.body.data.length, 1);

  const removed = await request(app)
    .delete(apiPath(`/@${ns}/alpha/reviews/mine`))
    .set(bearer(viewer.token))
    .expect(204);
  assert.equal(removed.status, 204);
  await request(app)
    .delete(apiPath(`/@${ns}/alpha/reviews/mine`))
    .set(bearer(viewer.token))
    .expect(404);
  const afterDelete = await request(app)
    .get(apiPath(`/@${ns}/alpha/reviews`))
    .expect(200);
  assert.deepEqual(afterDelete.body.summary, { average: 5, count: 1 });
});

test('reviews are refused on unpublished and held extensions', async () => {
  const { admin, viewer, viewer2, ns } = await setup();
  const fresh = await signupAndAccept(app, uniqNs());
  const freshNs = fresh.user.namespace;
  await publishProject(app, freshNs, 'gamma', fresh.token, { code: '// gamma' });
  await request(app)
    .post(apiPath(`/@${freshNs}/gamma/reviews`))
    .set(bearer(viewer.token))
    .send({ rating: 4 })
    .expect(404);

  await request(app)
    .post(apiPath(`/admin/extensions/${ns}/alpha/hold`))
    .set(bearer(admin.token))
    .send({ reason: 'Under review.' })
    .expect(200);
  await request(app)
    .post(apiPath(`/@${ns}/alpha/reviews`))
    .set(bearer(viewer2.token))
    .send({ rating: 4 })
    .expect(404);
});

test('rating sort uses the weighted score and pages cleanly', async () => {
  const { owner, viewer, viewer2, ns } = await setup();
  await publishProject(app, ns, 'beta', owner.token, { code: '// beta' });

  // alpha: two 5s -> (10 + 15) / (2 + 5) = 3.571
  await review(viewer.token, ns, 'alpha', { rating: 5 }).expect(201);
  await review(viewer2.token, ns, 'alpha', { rating: 5 }).expect(201);
  // beta: one 5 -> (5 + 15) / (1 + 5) = 3.333
  await review(viewer.token, ns, 'beta', { rating: 5 }).expect(201);

  const ranked = await request(app).get(apiPath('/extensions?sort=rating')).expect(200);
  assert.deepEqual(
    ranked.body.data.map((row) => row.id),
    ['alpha', 'beta'],
  );
  assert.deepEqual(ranked.body.data[0].rating, { average: 5, count: 2 });

  const first = await request(app).get(apiPath('/extensions?sort=rating&limit=1')).expect(200);
  assert.equal(first.body.data.length, 1);
  const next = await request(app).get(first.body._links.next).expect(200);
  assert.deepEqual(
    next.body.data.map((row) => row.id),
    ['beta'],
  );
  await request(app).get(apiPath('/extensions?sort=rating&page=bad')).expect(400);
});

test('reviews can be reported and the report names the review', async () => {
  const { admin, owner, viewer, viewer2, ns } = await setup();
  const created = await review(viewer.token, ns, 'alpha', {
    rating: 1,
    body: 'Abusive text.',
  }).expect(201);

  await request(app)
    .post(apiPath('/reports'))
    .set(bearer(viewer2.token))
    .send({
      targetType: 'review',
      targetReviewId: created.body.id,
      reason: 'harassment',
      description: 'The review is abusive.',
    })
    .expect(201);

  const mine = await request(app).get(apiPath('/reports')).set(bearer(viewer2.token)).expect(200);
  assert.equal(mine.body.data[0].target.type, 'review');
  assert.equal(mine.body.data[0].target.reviewId, created.body.id);

  const queue = await request(app)
    .get(apiPath('/admin/reports'))
    .set(bearer(admin.token))
    .expect(200);
  assert.equal(queue.body.data[0].target.reviewId, created.body.id);
  assert.equal(queue.body.data[0].target.id, 'alpha');
  assert.equal(queue.body.data[0].target.namespace, ns);

  await request(app)
    .post(apiPath('/reports'))
    .set(bearer(owner.token))
    .send({
      targetType: 'review',
      targetReviewId: '999999',
      reason: 'other',
      description: 'Missing review.',
    })
    .expect(404);
});
