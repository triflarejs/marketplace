---
title: Security
description: Contain builds, harden the host, and protect secrets.
---

# Security

## Runtime

The API must run on Node.js 26.13 or newer. Publishers upload code, and the API
compiles that code in a child process with Node's permission flag. Node 26 is
the first release where this flag denies outbound network access to that
child. On older releases the build could reach internal services.

The API checks the Node version at startup and refuses to compile on older
runtimes. The published images pin Node 26.13.1. If you build your own image,
pin Node 26.

## Build boundary

Publishing and review compile untrusted code. The API gives each build:

- a fresh temporary directory,
- a stripped environment,
- a wall-clock timeout and memory limits,
- filesystem access for that directory and the registry's own dependencies,
- symlink checks before and after the build.

Node's permission model is a seat belt, not a security boundary. Project code
can follow symlinks outside its grants and create new symlinks while it runs,
and build hooks can run shell commands. Control what a build can reach from the
outside:

- Run the API in a container or mount namespace with only a scratch-writable
  volume for builds.
- Do not mount the Docker socket, application config, source control, or cloud
  credentials into the API container.
- Run the service as an unprivileged user. The published images already do.
- Deny outbound network access at the container or host firewall, including
  IPv6 and Unix sockets. Leave only what the API itself needs, such as the
  database, your mail provider, and webhook targets.

The API resolves and checks webhook targets against private address ranges
before each delivery. That check is not a replacement for an outbound network
policy.

## Network and proxy

- Publish the site only through a TLS-terminating proxy. Keep the app ports on
  loopback or on a private container network.
- Turn on **Require HTTPS** and **Behind a reverse proxy** on the API when the
  proxy ends TLS. The proxy flag lets the API read the forwarded scheme and
  client address, so rate limits count each visitor.
- Keep **Allowed browser origins** empty when the UI and API share one site.
  If browsers call the API from another site, list those exact origins. `*`
  allows any origin; use it only when you mean it.
- Set **Registration** to `closed` in the API's `config.yaml` after the
  accounts you need exist, if people should not sign up themselves. The first
  account becomes an administrator, so create it as soon as setup finishes.
- Enable passkeys for administrator accounts in **Settings → Security**, and
  protect the accounts that can open **Administration**.

## Secrets

The two `config.yaml` files, the API data folder, the database, and backups
hold sensitive data:

- The database password is in the API configuration.
- Generated download keys are in `/app/data/secrets`.
- OpenID Connect needs `secrets.flowCookieKey` in the API configuration.
- The UI session secret signs session cookies.

Keep these files out of source control, restrict who can read the volumes, and
encrypt backups. Read the API and UI logs before you share them; support
requests that include log excerpts should have secrets and links removed.
