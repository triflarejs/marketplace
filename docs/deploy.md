---
title: Deploy
description: Start the API, the UI, and PostgreSQL, then complete first-run setup.
---

# Deploy

The images are published to:

- `ghcr.io/triflarejs/marketplace-api`
- `ghcr.io/triflarejs/marketplace-ui`

Use `latest` for stable releases, `beta` or `alpha` for pre-releases, or a
version tag such as `1.2.3` to stay on one release.

Both images run as an unprivileged user, listen on a fixed port, and keep their
configuration and data in `/app/data`:

| App | Port | Data folder | Contents                                                             |
| --- | ---- | ----------- | -------------------------------------------------------------------- |
| API | 3000 | `/app/data` | `config.yaml`, published files, sources, keys, temporary build files |
| UI  | 3001 | `/app/data` | `config.yaml`                                                        |

The UI image ships no `config.yaml`; its setup screen writes one to the data
folder.

## Compose example

This Compose file is a starting point for a real deployment. Put it in a new
folder with an `.env` file that sets `POSTGRES_PASSWORD`.

```yaml
name: marketplace

services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: triflare
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}
      POSTGRES_DB: triflare
    volumes:
      - postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U triflare -d triflare']
      interval: 5s
      timeout: 5s
      retries: 10

  api:
    image: ghcr.io/triflarejs/marketplace-api:latest
    restart: unless-stopped
    ports:
      - '127.0.0.1:3000:3000'
    volumes:
      - api-data:/app/data
    depends_on:
      db:
        condition: service_healthy

  ui:
    image: ghcr.io/triflarejs/marketplace-ui:latest
    restart: unless-stopped
    ports:
      - '127.0.0.1:3001:3001'
    volumes:
      - ui-data:/app/data
    depends_on:
      - api

volumes:
  postgres-data:
  api-data:
  ui-data:
```

Start it:

```sh
printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env
docker compose up -d
```

The ports are bound to loopback because a reverse proxy on the same machine
should be the only thing that reaches them. If your proxy runs in another
container, put it on the same network and remove the loopback port bindings.
Do not publish these ports directly to the internet.

The repository's root `docker-compose.yaml` is a local development example. It
builds from source and is not a deployment template.

## First-run setup

Set up the API first, then the UI. Each setup screen writes a `config.yaml`
into that app's data volume, so the settings survive a redeployment.

### API setup

Open `http://127.0.0.1:3000/onboarding`. On a remote server, use an SSH tunnel
instead of opening the port:

```sh
ssh -L 3000:127.0.0.1:3000 -L 3001:127.0.0.1:3001 user@your-server
```

Then open `http://127.0.0.1:3000/onboarding` on your own machine.

Fill in:

- **PostgreSQL connection URL**: for the example Compose stack, use
  `postgres://triflare:<password>@db:5432/triflare` with the password from
  `.env`. The database user must be allowed to create and change tables,
  because the API applies pending migrations on boot.
- **Public base URL of this API**: the address a browser uses, without `/v1`,
  for example `https://registry.example.com`. Install links, badges, and
  sign-in redirects are built from it.
- **Environment**: choose `Production` for a live instance. This turns on
  production checks, such as refusing the log-only mail driver.
- **API path prefix**: keep `/v1` unless your proxy needs another prefix.
- **Require HTTPS** and **Behind a reverse proxy**: turn both on when a proxy
  ends TLS for this instance. Leave them off while you reach the port directly.
- **Browser origins**: leave empty when the UI and API share one site. Add the
  exact origins if browsers call the API from another site.
- **Registration**: choose whether people can create accounts themselves.
  The first account is an administrator either way.
- **Process is supervised**: turn this on when the container has
  `restart: unless-stopped`. It lets the admin page restart the process.
- **CLI approval page**: set this to `https://registry.example.com/device` to
  let the Extend CLI sign in through the browser. Leave it empty to turn the
  device sign-in flow off.
- **Download address hash key**: leave empty to generate one in the data
  folder. Changing it later clears the hashes already stored.

Save the form. The API applies database migrations and starts serving.

### UI setup

Open `http://127.0.0.1:3001/onboarding` (through the same SSH tunnel if you
need one). Fill in:

- **API URL (server)**: the address the UI container uses to reach the API,
  for example `http://api:3000/v1`.
- **API URL (browser)**: the address a visitor's browser uses, for example
  `https://registry.example.com/v1`.
- **Environment**: choose `Production` for a live instance. In production the
  session cookie is sent over HTTPS only by default.
- **Session signing secret**: leave empty to generate one. Changing it later
  signs every account out.
- **Secure session cookie**: keep on in production.

Save the form. The UI now redirects visitors to the site.

### First administrator

Open your site, create an account, and sign in. The first account on an empty
registry becomes the administrator and can open **Administration** from the
account menu.

## Reverse proxy

Point DNS at your proxy and route traffic like this:

| Path                              | Backend                 |
| --------------------------------- | ----------------------- |
| `/v1` and everything under it     | API on `127.0.0.1:3000` |
| `/health` and `/ready` (optional) | API on `127.0.0.1:3000` |
| Everything else                   | UI on `127.0.0.1:3001`  |

Forward the original host, scheme, and client address. If your proxy buffers
request bodies, allow at least as much as your upload limits. Set the API's
**Public base URL** to the public origin and the UI's browser API URL to
`https://<your-domain>/v1`, with the same path prefix your proxy forwards.

If the UI and API are on different sites, list the UI's origin in the API's
**Browser origins** setting. Keep the two on one site when you can.

## Health and logs

The API answers two probes at the origin root, outside `/v1`:

- `/health` returns `status: "ok"` with the version and uptime. It answers
  before setup is complete too.
- `/ready` checks that the database answers and the schema is migrated. It
  returns `503` until it can.

Both images include a container health check. For an external monitor, use
`/ready` on the API and `/` on the UI.

Read logs with `docker compose logs -f api ui`. The API writes one timestamped
line per event and sends warnings and errors to stderr. Request logging is off
by default; turn it on in **Administration → Registry** when you need it.
