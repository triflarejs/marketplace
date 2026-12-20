import { test, beforeAll as before } from 'rstack/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import request from 'supertest';
import { writeDriverInstances } from '../src/drivers/admin.ts';
import { apiPath, bearer, boot, makeConfig, resetDb, signupAndAccept } from './helpers.ts';

let app;
let db;
let configPath;
let token;

before(async () => {
  const base = makeConfig({
    auth: { methods: [{ driver: 'password' }, { driver: 'magic-link' }] },
    mail: {
      drivers: [
        { driver: 'file' },
        {
          id: 'relay',
          driver: 'resend',
          options: {
            apiKey: 're_secret',
            from: 'no-reply@example.com',
          },
        },
      ],
    },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triflare-admin-drivers-'));
  configPath = path.join(dir, 'config.yaml');
  fs.writeFileSync(
    configPath,
    YAML.stringify({
      database: { url: base.database.url },
      auth: { methods: base.auth.methods },
      mail: { drivers: base.mail.drivers },
    }),
  );
  const booted = await boot(
    { ...base, configPath },
    // The temp directory is not a mount of its own, and the check that decides
    // whether the file survives a recreate is told so rather than left to the
    // machine the suite runs on.
    { storageProbe: { mountInfo: null, container: false } },
  );
  app = booted.app;
  db = booted.db;
  await resetDb();
  const account = await signupAndAccept(app, 'admin');
  token = account.token;
});

// The image carries no config.yaml, so the first driver change on a fresh
// instance is what brings the file into being.
test('a driver change creates the config file when there is none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triflare-admin-drivers-'));
  const target = path.join(dir, 'config.yaml');
  writeDriverInstances({ configPath: target, kind: 'storage', instances: [{ driver: 'local' }] });
  assert.deepEqual(YAML.parse(fs.readFileSync(target, 'utf8')), {
    drivers: { storage: { driver: 'local' } },
  });
});

test('GET /admin/drivers lists the instances, their options and what could run', async () => {
  const r = await request(app).get(apiPath('/admin/drivers')).set(bearer(token)).expect(200);
  assert.deepEqual(
    r.body.drivers.auth.instances.map((entry) => entry.driver),
    ['password', 'magic-link'],
  );
  assert.ok(r.body.drivers.auth.available.some((entry) => entry.driver === 'magic-password'));
  assert.ok(r.body.drivers.mail.available.some((entry) => entry.driver === 'smtp'));
  const compilers = r.body.drivers.compiler.available;
  assert.ok(compilers.some((entry) => entry.driver === 'extend' && entry.label === 'Extend 1+'));
  const prerelease = compilers.find((entry) => entry.driver === 'extend-prerelease');
  assert.equal(prerelease?.label, 'Extend PR');
  assert.match(prerelease?.warning, /potentially unsafe/i);

  const relay = r.body.drivers.mail.instances.find((entry) => entry.id === 'relay');
  assert.deepEqual(relay.options.apiKey, { set: true });
  assert.equal(relay.options.from, 'no-reply@example.com');

  const mailTriggers = r.body.drivers.mail.available.find(
    (entry) => entry.driver === 'file',
  )?.triggers;
  assert.ok(Array.isArray(mailTriggers));
  const sendTest = mailTriggers.find((trigger) => trigger.id === 'send-test-email');
  assert.equal(sendTest?.label, 'Send test email');
  assert.deepEqual(
    sendTest?.input.map((field) => [field.key, field.type, field.required]),
    [['to', 'email', true]],
  );
  assert.equal('run' in sendTest, false);
});

test('a dry run reports the change without writing it', async () => {
  const before = fs.readFileSync(configPath, 'utf8');
  const r = await request(app)
    .put(apiPath('/admin/drivers/auth?dryRun=1'))
    .set(bearer(token))
    .send({
      instances: [{ driver: 'password' }, { driver: 'magic-link' }, { driver: 'magic-password' }],
    })
    .expect(200);
  assert.equal(r.body.dryRun, true);
  assert.equal(fs.readFileSync(configPath, 'utf8'), before);
});

test('a method set is written to the file and swapped in', async () => {
  const r = await request(app)
    .put(apiPath('/admin/drivers/auth'))
    .set(bearer(token))
    .send({
      instances: [{ driver: 'password' }, { driver: 'magic-link' }, { driver: 'magic-password' }],
    })
    .expect(200);
  assert.equal(r.body.kind, 'auth');
  assert.ok(['live', 'restart'].includes(r.body.applied));
  assert.ok(r.body.revision >= 1);

  const saved = YAML.parse(fs.readFileSync(configPath, 'utf8'));
  assert.deepEqual(
    saved.auth.methods.map((entry) => entry.driver),
    ['password', 'magic-link', 'magic-password'],
  );
});

test('an unknown driver is refused and the file is left alone', async () => {
  const before = fs.readFileSync(configPath, 'utf8');
  const r = await request(app)
    .put(apiPath('/admin/drivers/auth'))
    .set(bearer(token))
    .send({ instances: [{ driver: 'pigeon' }] })
    .expect(422);
  assert.match(r.body.errors[0].message, /Unknown driver/);
  assert.equal(fs.readFileSync(configPath, 'utf8'), before);
});

test('a secret submitted as its mask keeps the stored value', async () => {
  await request(app)
    .put(apiPath('/admin/drivers/mail'))
    .set(bearer(token))
    .send({
      instances: [
        { driver: 'file' },
        {
          id: 'relay',
          driver: 'resend',
          options: {
            apiKey: { set: true },
            from: 'no-reply@example.com',
          },
        },
      ],
    })
    .expect(200);
  const saved = YAML.parse(fs.readFileSync(configPath, 'utf8'));
  const relay = saved.mail.drivers.find((entry) => entry.id === 'relay');
  assert.equal(relay.options.apiKey, 're_secret');
});

test('setting a captcha driver probes its configuration and succeeds', async () => {
  const r = await request(app)
    .put(apiPath('/admin/drivers/captcha'))
    .set(bearer(token))
    .send({
      instances: [
        { driver: 'turnstile', options: { secret: 'turnstile-secret', siteKey: 'site-key' } },
      ],
    })
    .expect(200);
  assert.equal(r.body.kind, 'captcha');
  assert.equal(r.body.instances.length, 1);
  assert.equal(r.body.instances[0].driver, 'turnstile');
  assert.deepEqual(r.body.instances[0].options.secret, { set: true });
  const saved = YAML.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(saved.drivers.captcha.driver, 'turnstile');
});

test('a trigger validates input and unknown targets are refused', async () => {
  const bad = await request(app)
    .post(apiPath('/admin/drivers/mail/file/triggers/send-test-email'))
    .set(bearer(token))
    .send({ input: { to: 'not-an-email' } })
    .expect(422);
  assert.equal(bad.body.errors[0].field, 'to');
  assert.match(bad.body.errors[0].message, /email/i);

  await request(app)
    .post(apiPath('/admin/drivers/mail/missing/triggers/send-test-email'))
    .set(bearer(token))
    .send({ input: { to: 'test@example.com' } })
    .expect(404);
  await request(app)
    .post(apiPath('/admin/drivers/mail/file/triggers/missing'))
    .set(bearer(token))
    .send({ input: {} })
    .expect(404);
});

test('a mail trigger sends through its instance and records an outbox row', async () => {
  const r = await request(app)
    .post(apiPath('/admin/drivers/mail/file/triggers/send-test-email'))
    .set(bearer(token))
    .send({ input: { to: 'trigger@example.com' } })
    .expect(200);
  assert.equal(r.body.kind, 'mail');
  assert.equal(r.body.instanceId, 'file');
  assert.equal(r.body.triggerId, 'send-test-email');
  assert.match(r.body.summary, /Test email saved/);
  assert.ok(fs.existsSync(r.body.details.file));

  const row = await db.MailOutbox.findFirst({
    where: { Subject: 'Driver test email' },
  });
  assert.ok(row);
  assert.equal(row.Status, 'sent');
  assert.equal(row.Driver, 'file');

  const auditRow = await db.AuditLog.findFirst({
    where: { Action: 'drivers.trigger' },
  });
  assert.ok(auditRow);
  assert.equal(auditRow.Detail.kind, 'mail');
  assert.equal(auditRow.Detail.triggerId, 'send-test-email');
  assert.equal(auditRow.Detail.ok, true);
});

test('storage and scanner triggers run and return details', async () => {
  const storage = await request(app)
    .post(apiPath('/admin/drivers/storage/local/triggers/check-storage'))
    .set(bearer(token))
    .send({ input: {} })
    .expect(200);
  assert.match(storage.body.summary, /ready/i);
  assert.ok(fs.existsSync(storage.body.details.dir));

  const scan = await request(app)
    .post(apiPath('/admin/drivers/scanner/patterns/triggers/scan-sample'))
    .set(bearer(token))
    .send({ input: { source: 'fetch("http://example.com")' } })
    .expect(200);
  assert.ok(scan.body.details.count >= 2);
  assert.ok(scan.body.details.warnings.some((warning) => warning.code === 'fetch'));
  assert.ok(scan.body.details.warnings.some((warning) => warning.code === 'insecure-http'));
});

test('the notification trigger creates a notification for the named account', async () => {
  const r = await request(app)
    .post(apiPath('/admin/drivers/notify/in-app/triggers/send-test-notification'))
    .set(bearer(token))
    .send({ input: { namespace: 'admin' } })
    .expect(200);
  assert.match(r.body.summary, /@admin/);
  const row = await db.Notifications.findFirst({
    where: { Kind: 'driver.test' },
  });
  assert.ok(row);
  assert.equal(row.Message, 'This is a test notification from the drivers admin.');
});

test('a failed trigger returns a normal error instead of an outage status', async () => {
  const r = await request(app)
    .post(apiPath('/admin/drivers/notify/in-app/triggers/send-test-notification'))
    .set(bearer(token))
    .send({ input: { namespace: 'missing-account' } })
    .expect(422);
  assert.match(r.body.detail, /There is no account/);
});

test('the system endpoint describes the process and refuses what it cannot do', async () => {
  const system = await request(app).get(apiPath('/admin/system')).set(bearer(token)).expect(200);
  assert.equal(system.body.supervised, false);
  assert.equal(system.body.configPath, configPath);
  assert.ok(system.body.driversRevision.auth >= 1);

  await request(app).post(apiPath('/admin/system/reload')).set(bearer(token)).expect(409);
  await request(app)
    .post(apiPath('/admin/system/restart'))
    .set(bearer(token))
    .send({ confirm: 'restart' })
    .expect(409);
});

test('only an admin reaches the driver surface', async () => {
  await request(app).get(apiPath('/admin/drivers')).expect(401);
  await request(app)
    .post(apiPath('/admin/drivers/mail/file/triggers/send-test-email'))
    .send({ input: { to: 'test@example.com' } })
    .expect(401);
  const normal = await signupAndAccept(app, 'normaluser');
  await request(app).get(apiPath('/admin/drivers')).set(bearer(normal.token)).expect(403);
  await request(app)
    .post(apiPath('/admin/drivers/mail/file/triggers/send-test-email'))
    .set(bearer(normal.token))
    .send({ input: { to: 'test@example.com' } })
    .expect(403);
});

test('trigger runs are rate limited per admin', async () => {
  let status = 200;
  let attempts = 0;
  while (status !== 429 && attempts < 40) {
    attempts += 1;
    const r = await request(app)
      .post(apiPath('/admin/drivers/scanner/patterns/triggers/scan-sample'))
      .set(bearer(token))
      .send({ input: { source: 'fetch("x")' } });
    status = r.status;
  }
  assert.equal(status, 429);
  assert.ok(attempts >= 2);
});

test('the update response keeps the saved instances after the reload closes the old host', async () => {
  const original = app.locals.system.reload;
  // A reload swaps in a fresh app and closes this driver host, which clears
  // its entries; the response must not be built from that host afterwards.
  app.locals.system.reload = async () => {
    await app.locals.drivers.close();
    return { driversRevision: { captcha: 1 } };
  };
  try {
    const r = await request(app)
      .put(apiPath('/admin/drivers/captcha'))
      .set(bearer(token))
      .send({ instances: [{ driver: 'none' }] })
      .expect(200);
    assert.equal(r.body.instances.length, 1);
    assert.equal(r.body.instances[0].driver, 'none');
    assert.equal(r.body.revision, 1);
  } finally {
    app.locals.system.reload = original;
  }
});
