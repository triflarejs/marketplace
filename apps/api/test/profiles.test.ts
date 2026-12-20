import { test, beforeAll as before, beforeEach, afterAll as after } from 'rstack/test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  FIXTURE_PASSWORD,
  acceptTerms,
  apiPath,
  approveVersion,
  bearer,
  boot,
  publishProject,
  resetDb,
  signup,
  signupAndAccept,
  uniqNs,
} from './helpers.ts';

let app;
let db;
before(async () => {
  ({ app, db } = await boot());
});
beforeEach(resetDb);
after(async () => {
  await db.$disconnect();
});

test('profile fields round-trip through PATCH and the public user', async () => {
  const { user, token } = await signupAndAccept(app, uniqNs());
  const ns = user.namespace;

  const patched = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({
      bio: 'I make extensions.',
      website: 'https://example.com/~dev',
      github: 'octocat',
      avatarUrl: 'https://cdn.example.com/a.png',
      bannerUrl: 'https://cdn.example.com/b.png',
    })
    .expect(200);
  assert.equal(patched.body.bio, 'I make extensions.');
  assert.equal(patched.body.website, 'https://example.com/~dev');
  assert.equal(patched.body.github, 'octocat');
  assert.equal(patched.body.avatarUrl, 'https://cdn.example.com/a.png');
  assert.equal(patched.body.bannerUrl, 'https://cdn.example.com/b.png');

  // The public view exposes them too.
  const pub = await request(app)
    .get(apiPath(`/users/${ns}`))
    .expect(200);
  assert.equal(pub.body.bio, 'I make extensions.');
  assert.equal(pub.body.github, 'octocat');
});

test('profile validation rejects bad URLs, long bios, and malformed github names', async () => {
  const { user, token } = await signupAndAccept(app, uniqNs());
  const ns = user.namespace;

  const bad = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({
      bio: 'x'.repeat(281),
      website: 'javascript:alert(1)',
      github: 'not a name!',
    });
  assert.equal(bad.status, 422);
  const fields = bad.body.errors.map((e) => e.field).sort();
  assert.deepEqual(fields, ['bio', 'github', 'website']);

  const longUrl = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({ avatarUrl: `https://example.com/${'a'.repeat(400)}` });
  assert.equal(longUrl.status, 422);
});

test('profile fields can be cleared with null', async () => {
  const { user, token } = await signupAndAccept(app, uniqNs());
  const ns = user.namespace;
  await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({ bio: 'hello', website: 'https://example.com' })
    .expect(200);
  const cleared = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({ bio: null, website: null })
    .expect(200);
  assert.equal(cleared.body.bio, '');
  assert.equal(cleared.body.website, null);
});

test('avatar serves a deterministic identicon and honors avatar_url', async () => {
  const a = await signupAndAccept(app, 'identicon-a');
  const b = await signupAndAccept(app, 'identicon-b');

  const first = await request(app).get(apiPath(`/users/identicon-a/avatar`)).expect(200);
  assert.match(first.headers['content-type'], /image\/svg\+xml/);
  const art = first.text ?? first.body.toString('utf8');
  assert.match(art, /<svg /);
  assert.match(art, /<rect/);

  const again = await request(app).get(apiPath(`/users/identicon-a/avatar`)).expect(200);
  assert.equal(again.text ?? again.body.toString('utf8'), art, 'same namespace, same identicon');

  const other = await request(app).get(apiPath(`/users/identicon-b/avatar`)).expect(200);
  const otherArt = other.text ?? other.body.toString('utf8');
  assert.notEqual(otherArt, art, 'different namespaces get different art');

  void a;
  void b;

  // A user with an avatar_url redirects to it.
  const { user, token } = await signupAndAccept(app, uniqNs());
  await request(app)
    .patch(apiPath(`/users/${user.namespace}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({ avatarUrl: 'https://cdn.example.com/me.png' })
    .expect(200);
  const res = await request(app).get(apiPath(`/users/${user.namespace}/avatar`));
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, 'https://cdn.example.com/me.png');
});

test('password-only change still skips the terms gate', async () => {
  // A user who has not accepted terms can still rotate their password. The
  // currentPassword is the fixture password: without it the very first signup
  // (the bootstrap admin) is what answers here, and admins are exempt from the
  // check, so the test would not exercise the ordinary path.
  const r = await signup(app, uniqNs());
  assert.equal(r.status, 201);
  const patched = await request(app)
    .patch(apiPath(`/users/${r.body.user.namespace}`))
    .set('If-Match', '*')
    .set(bearer(r.body.token))
    .send({ password: 'newpassword1', currentPassword: FIXTURE_PASSWORD });
  assert.equal(patched.status, 200);
});

test('a password change does not carry a profile or role edit past the terms gate', async () => {
  // The exemption is for the password alone. Attaching any other field used to
  // waive the gate for the whole request.
  const admin = await signup(app, uniqNs());
  assert.equal(admin.status, 201);
  const r = await signup(app, uniqNs());
  assert.equal(r.status, 201);
  const ns = r.body.user.namespace;

  const gated = [
    {
      field: 'bio',
      body: {
        password: 'newpassword1',
        currentPassword: FIXTURE_PASSWORD,
        bio: 'sneaky',
      },
    },
    {
      field: 'displayName',
      body: {
        password: 'newpassword1',
        currentPassword: FIXTURE_PASSWORD,
        displayName: 'new name',
      },
    },
    {
      field: 'role',
      body: {
        password: 'newpassword1',
        currentPassword: FIXTURE_PASSWORD,
        role: 'admin',
      },
    },
  ];
  for (const { field, body } of gated) {
    // A fresh token each time: a successful password change revokes the session.
    const fresh = await signup(app, uniqNs());
    assert.equal(fresh.status, 201);
    const patched = await request(app)
      .patch(apiPath(`/users/${fresh.body.user.namespace}`))
      .set('If-Match', '*')
      .set(bearer(fresh.body.token))
      .send(body);
    assert.equal(patched.status, 403, `${field} should stay behind the terms gate`);
  }

  // Accepting the terms is itself exempt from the gate, but only on its own:
  // riding it in with a profile edit would be the same smuggling.
  const acceptancePlusEdit = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(r.body.token))
    .send({ termsAcceptedVersion: 1, bio: 'sneaky' });
  assert.equal(acceptancePlusEdit.status, 403);

  // The control: bio on its own is refused too, so the 403s above are the gate
  // and not a validation error.
  const bioOnly = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(r.body.token))
    .send({ bio: 'sneaky' });
  assert.equal(bioOnly.status, 403);

  // Once the terms are accepted, the same combined update goes through.
  await acceptTerms(app, ns, r.body.token);
  const allowed = await request(app)
    .patch(apiPath(`/users/${ns}`))
    .set('If-Match', '*')
    .set(bearer(r.body.token))
    .send({
      password: 'newpassword1',
      currentPassword: FIXTURE_PASSWORD,
      bio: 'fine now',
    });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.bio, 'fine now');
});

test('changing username moves the old profile and extensions to an organization', async () => {
  const oldNs = uniqNs();
  const newNs = uniqNs();
  const { token } = await signupAndAccept(app, oldNs);
  await request(app)
    .patch(apiPath(`/users/${oldNs}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({
      displayName: 'Alice Maker',
      bio: 'Builds things.',
      website: 'https://alice.test',
    })
    .expect(200);
  const published = await publishProject(app, oldNs, 'widget', token);
  assert.equal(published.status, 201);
  await approveVersion(app, token, oldNs, 'widget', published.body.version);

  const renamed = await request(app)
    .patch(apiPath(`/users/${oldNs}`))
    .set('If-Match', '*')
    .set(bearer(token))
    .send({ namespace: newNs })
    .expect(200);
  assert.equal(renamed.body.namespace, newNs);
  assert.equal(renamed.body.displayName, newNs);
  assert.equal(renamed.body.bio, '');
  assert.equal(renamed.body.website, null);
  assert.equal(renamed.body.hasPublished, false);

  // The old session stays signed in and follows the account to the new name.
  const me = await request(app).get(apiPath('/me')).set(bearer(token)).expect(200);
  assert.equal(me.body.namespace, newNs);

  // The old username is now an organization with the copied profile.
  const org = await request(app)
    .get(apiPath(`/orgs/${oldNs}`))
    .expect(200);
  assert.equal(org.body.namespace, oldNs);
  assert.equal(org.body.displayName, 'Alice Maker');
  assert.equal(org.body.bio, 'Builds things.');
  assert.equal(org.body.website, 'https://alice.test');
  const owners = await request(app)
    .get(apiPath(`/orgs/${oldNs}/owners`))
    .expect(200);
  assert.deepEqual(
    owners.body.data.map((owner) => owner.namespace),
    [newNs],
  );

  // The extension stays at the old address and still resolves.
  const version = published.body.version;
  const ext = await request(app)
    .get(apiPath(`/@${oldNs}/widget/versions/${version}`))
    .expect(200);
  assert.equal(ext.body.namespace, oldNs);

  // Ownership rows moved from the account to the organization row.
  const orgRow = await db.Users.findUnique({ where: { Namespace: oldNs } });
  assert.equal(orgRow.Kind, 'organization');
  const userRow = await db.Users.findUnique({ where: { Namespace: newNs } });
  assert.equal(userRow.Kind, 'user');
  const extRow = await db.Extensions.findUnique({
    where: {
      Namespace_ExtensionId: { Namespace: oldNs, ExtensionId: 'widget' },
    },
  });
  assert.equal(Number(extRow.NamespaceId), Number(orgRow.Id));
  const versionRow = await db.Versions.findFirst({
    where: { Namespace: oldNs, ExtensionId: 'widget', Version: version },
  });
  assert.equal(Number(versionRow.OwnerId), Number(orgRow.Id));
  const ownership = await db.ExtensionOwners.findFirst({
    where: { Namespace: oldNs, ExtensionId: 'widget' },
  });
  assert.equal(Number(ownership.OwnerId), Number(orgRow.Id));
  const ownerLink = await db.OrganizationOwners.findFirst({
    where: { OrgId: orgRow.Id, UserId: userRow.Id },
  });
  assert.ok(ownerLink, 'the renamed account owns the old-namespace organization');

  // The organization cannot sign in; the account signs in under its new name.
  const oldLogin = await request(app)
    .post(apiPath('/sessions'))
    .send({ namespace: oldNs, password: FIXTURE_PASSWORD });
  assert.equal(oldLogin.status, 403);
  await request(app)
    .post(apiPath('/sessions'))
    .send({ namespace: newNs, password: FIXTURE_PASSWORD })
    .expect(201);
});

test('a username change is self-only, alone in its request, and needs a free valid name', async () => {
  const first = await signupAndAccept(app, uniqNs());
  const second = await signupAndAccept(app, uniqNs());
  const firstNs = first.user.namespace;
  const secondNs = second.user.namespace;

  const taken = await request(app)
    .patch(apiPath(`/users/${firstNs}`))
    .set('If-Match', '*')
    .set(bearer(first.token))
    .send({ namespace: secondNs });
  assert.equal(taken.status, 409);

  const invalid = await request(app)
    .patch(apiPath(`/users/${firstNs}`))
    .set('If-Match', '*')
    .set(bearer(first.token))
    .send({ namespace: 'Not Valid!' });
  assert.equal(invalid.status, 422);

  const same = await request(app)
    .patch(apiPath(`/users/${firstNs}`))
    .set('If-Match', '*')
    .set(bearer(first.token))
    .send({ namespace: firstNs });
  assert.equal(same.status, 422);

  const combined = await request(app)
    .patch(apiPath(`/users/${firstNs}`))
    .set('If-Match', '*')
    .set(bearer(first.token))
    .send({ namespace: uniqNs(), bio: 'sneaky' });
  assert.equal(combined.status, 422);

  // The first signup is the admin, but an admin cannot rename another account.
  const other = await request(app)
    .patch(apiPath(`/users/${secondNs}`))
    .set('If-Match', '*')
    .set(bearer(first.token))
    .send({ namespace: uniqNs() });
  assert.equal(other.status, 403);
});
