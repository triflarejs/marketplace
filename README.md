<div align="center">

<p><img src="https://github.com/triflarejs/marketplace/raw/refs/heads/alpha/assets/icon.svg" alt="Triflare Marketplace" width="96" height="96"></p>

# Triflare Marketplace

![](https://img.shields.io/github/v/release/triflarejs/marketplace)
![](https://img.shields.io/github/issues/triflarejs/marketplace)
![](https://img.shields.io/github/issues-pr/triflarejs/marketplace)
![](https://github.com/triflarejs/marketplace/actions/workflows/ci.yml/badge.svg)

_A registry for TurboWarp, PenguinMod, and MistWarp extensions built with Triflare Extend._

</div>

## Why

Extension authors build with [Triflare Extend](https://github.com/triflarejs/extend), but sharing a build means sending files by hand or hosting them yourself. Triflare Marketplace gives authors one place to publish releases and gives users one place to find and install them. The public instance runs at [marketplace.sdisk.us](https://marketplace.sdisk.us), and you can run your own registry.

## Features

- **Browse and install:** search extensions, read their pages, and copy install links for TurboWarp.
- **Publish with the Extend CLI:** `extend publish` uploads a release, and the API compiles it with the configured compiler.
- **Review and moderation:** first releases and releases with flagged patterns wait in a review queue.
- **Accounts and organizations:** password, passkey, OpenID Connect, email link, email code, generated password, and device code sign-in. Authors can manage organizations and collections.
- **Embeds and badges:** embed an extension or profile on another site, and add version or download badges.
- **Admin drivers:** swap authentication, mail, compiler, storage, and other services from the admin pages without editing files. See the configuration docs.

## Install

You need Docker Engine with Compose v2. The root Compose file builds a local stack from source. Both ports bind to loopback, and you choose the database password.

```sh
printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env
docker compose up -d --build
```

Open the API setup screen at `http://localhost:3000/onboarding` and the UI setup screen at `http://localhost:3001/onboarding`. Use the password from `.env` in the database URL. Each setup screen writes a `config.yaml` into its data volume. The first account you create becomes the administrator.

For a real deployment, use the Compose example and setup steps in [docs/deploy.md](docs/deploy.md). Do not copy the local Compose file.

## Usage

The web UI serves the site at port 3001 and calls the API at port 3000. The API contract is in `apps/api/openapi/v1.yaml`.

Publish an extension with the Extend CLI:

```sh
npm install -g @triflarejs/extend
extend login --url https://registry.example.com/v1
extend publish --url https://registry.example.com/v1
```

The API must run on Node.js 26.13 or newer. It compiles untrusted code and relies on Node 26's permission flag to block outbound network access during builds.

## Development

The repository is an npm workspace with `apps/api` (Express 5, Prisma 7, PostgreSQL) and `apps/ui` (React Router 8, React 19, Vite). Run commands from the repo root.

```sh
npm install
npm run check   # format, lint and typecheck both apps
npm run build   # build the API server and the UI bundles
npm test        # API and UI tests
```

The API tests need PostgreSQL. Start the test database first:

```sh
docker compose -f apps/api/compose.test.yaml up -d
```

Run one app with `npm run dev -w apps/api` (port 3000) or `npm run dev -w apps/ui` (port 3001).

## Compatibility

| Runtime  | Supported                  |
| -------- | -------------------------- |
| Node.js  | v26.13+                    |
| Docker   | Compose v2, for deployment |
| Deno     | Not supported              |
| Bun      | Not supported              |
| CommonJS | Not supported              |

## Docs

> You should read documentation from [here](https://triflarejs.github.io/marketplace) for the best experience.

- [Run a registry](docs/index.md): overview and first-run steps.
- [Deploy](docs/deploy.md): images, Compose example, reverse proxy, and health checks.
- [Configure](docs/configure.md): configuration files, registry settings, sign-in methods, mail, and build drivers.
- [Manage](docs/manage.md): administration, legal documents, backups, updates, and the Extend CLI.
- [Security](docs/security.md): the build boundary, host hardening, and secrets.

## Part of Triflare

Triflare Marketplace is part of [Triflare](https://github.com/triflarejs), building TypeScript tools for developers. See the [other products](https://github.com/triflarejs).

## Contributing

1. Fork and clone the repo
2. Install dependencies and run the checks:

   ```sh
   npm install
   npm run check   # format, lint and types
   npm test        # API and UI tests
   ```

   API tests need the test database: `docker compose -f apps/api/compose.test.yaml up -d`.

3. Open a pull request against `alpha`
