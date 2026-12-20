---
title: Configure
description: Change registry settings, sign-in methods, mail, and the build driver.
---

# Configure

## Where settings live

Each app reads its settings from a `config.yaml` file. In the containers the
file is `/app/data/config.yaml`. There are no environment variables that
override it.

Keep the data volumes from the Compose example. Both setup screens write their
settings there, and the API keeps published files, sources, and generated keys
under `/app/data` too.

Most day-to-day settings can be changed in the web UI. A few belong to the file
only. To change those, edit the API's or UI's `config.yaml` and restart that
container. After editing the API file, you can also use
**Administration → Drivers → Reload configuration** for settings that do not
need a new process. The page shows which saved settings need a restart.

API settings that are only in the file include:

- `database.url`
- `port` and `apiRoot`
- `environment`, `requireHttps`, `trustProxy`
- `auth.policy.registration` (`open` or `closed`)
- `secrets.flowCookieKey`
- `process.supervised` and `process.drainSeconds`

UI settings (`api.url`, `api.publicUrl`, `session.*`, `environment`, `port`)
are set by the UI setup screen. To change them later, edit the UI's
`config.yaml` and restart the UI container.

## Registry settings

Open **Administration → Registry** as an administrator.

**Registry settings** changes behavior without editing files:

- Announcement banner message and link.
- Public base URL.
- Session lifetime.
- Default and maximum page sizes.
- Maximum release size, stored bytes per account, source upload, and profile
  image size.
- Compiler timeout, V8 heap, address space, and whether to minify compiled
  extensions.
- Request logging.
- Retention for download events, analytics events, and mail outbox entries.
- Allowed browser origins.

Some changes apply immediately. The page shows a **Restart required** notice
for the ones that do not.

**Broadcast** sends one notification to every account. It is for short
announcements, not email.

**Usage data** shows the registry's metrics as text. Copy it into your
monitoring tool.

## Drivers

Open **Administration → Drivers** to see and change how the registry handles
sign-in, mail, builds, and other services. Each kind lists the active drivers
and the drivers that are available in this build. Every driver has a form for
its own options. Drivers that offer checks show a test action on their card,
such as **Send test email**, **Check compiler**, or **Test file**.

Auth and mail changes say **Restart the process to apply them**. Other kinds
apply without a restart. A change that would lock out accounts or remove
linked data asks for confirmation first.

The process card on the same page shows when the process started, the last
reload, and the configuration file in use:

- **Reload configuration** reloads the file and drivers without closing the
  listening socket.
- **Restart process** asks the process to exit so its supervisor starts it
  again. It works only when **Process is supervised** is on and Docker
  Compose, systemd, or another supervisor will restart the container.

### Sign-in methods

The **Authentication** kind lists the sign-in methods this instance offers:
Password, Passkey, OpenID Connect, Email link, Email code, Generated password,
and Device code.

- **Password** is the default. Remove it only if another method can sign you
  in.
- **Passkey** uses the hostname of the public base URL as its domain unless
  you set a relying party ID.
- **OpenID Connect** needs an issuer URL, client ID, client secret, and the
  redirect URL `https://<your-domain>/v1/auth/oidc/callback` registered with
  the provider. The API also needs `secrets.flowCookieKey` in its
  `config.yaml`: at least 44 characters of random data, for example
  `openssl rand -base64 32`.
- **Email link**, **Email code**, and **Generated password** send mail. They
  need a working mail driver.
- **Device code** lets the Extend CLI sign in through a browser page. Set its
  approval page to `https://<your-domain>/device`.

Keep at least one sign-in method that the administrator can use before you
remove another.

### Mail

The **Mail** kind controls outbound mail. Available drivers are No mail, Log
only, SMTP, Resend, Postmark, SendGrid, Mailgun, HTTP gateway, and File.

- **No mail** is the default. Methods that send mail are refused while it is
  active.
- **Log only** writes messages to the log. Production refuses it.
- **File** writes one `.eml` file per message under `/app/data/mail`.
- The provider drivers take the provider's API key and from address.

Use the **Check connection** and **Send test email** actions after you save a
driver. Failed messages appear in **Administration → Outbox**, where you can
read them and send them again.

### Build driver

The **Compiler** kind chooses how published extensions are built when someone
publishes or a moderator approves a release.

- **Extend 1+** is the default and uses the current `@triflarejs/extend`
  package.
- **Extend PR** uses the old `@triflare/extend` v0.3.0 package. The page warns
  that it is potentially unsafe. Use it only for projects that still need the
  old package.
- **Custom CLI** runs the script path you give it. Its build still gets the
  same limits and isolation as the bundled compilers.

Use **Check compiler** (or **Check script**) after changing this driver. Limits
such as timeout and memory are in **Administration → Registry**.

### Other kinds

The same page also lists storage, jobs, search, captcha, scanner,
notifications, and metrics drivers. Change these only when you have a specific
reason. Changing the storage driver does not move existing published files;
treat it as a migration, not a setting.

## Secrets

Treat both `config.yaml` files and the API data folder as secrets.

- The UI session signing secret signs session cookies. Changing it signs every
  account out.
- `secrets.flowCookieKey` seals the OpenID Connect flow cookie. It must match
  across API instances and must survive restarts.
- `secrets.downloadHashKey` hashes download addresses. If left empty, the API
  generates a key in `/app/data/secrets`. Changing it clears existing hashes.
- The database URL in the API file includes the database password.

Do not commit either `config.yaml` to source control. Keep backups of the
volumes private.
