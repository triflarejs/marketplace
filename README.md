<div align="center">

<img src="assets/icon.svg" width="75" alt="The Triflare Extend logo" style="padding-bottom: 20px;"/>

# Triflare Marketplace

Find extensions, and share yours.

</div>

## Overview

Triflare Marketplace is a registry of TurboWarp, PenguinMod, and MistWarp extensions built with [Triflare Extend](https://github.com/triflarejs/extend). The public instance is at [marketplace.sdisk.us](https://marketplace.sdisk.us).

You can download extensions, publish your own, embed a profile or an extension on another site, show badges, and manage organizations. An instance can add or remove drivers for authentication, email, and compiler services instead of editing a flat config for each one.

Both apps read their identity, defaults, and branding from `product.yml` with [`@triflarejs/libproduct`](https://www.npmjs.com/package/@triflarejs/libproduct). Server logs use [`@triflarejs/libconsole`](https://www.npmjs.com/package/@triflarejs/libconsole) in server mode. Runtime settings remain in `config.yaml`.

Publishing uses the Extend 1+ compiler driver by default. Administrators can select Extend PR, which uses the old Extend v0.3.0 package and is potentially unsafe.

## Installation

You need Docker Engine with Compose v2. The included stack is for local use: both web ports are bound to loopback, and you choose the database password.

```bash
printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env
docker compose up -d --build
```

This starts the API and the web UI. On the API's setup screen, use that password in the database URL. To run the API alone, remove the `ui` service from `docker-compose.yml`. For a deployment, follow [docs/deploy.md](docs/deploy.md) instead of copying the Compose example.

## Development

The repository is an npm workspace with `apps/api` and `apps/ui`. It requires Node.js 26.13 or newer.

```bash
npm install
npm run check   # format, lint, and typecheck both apps
npm run build   # build the API server and the UI bundles
npm test        # API and UI tests
```

The API tests need PostgreSQL. Start the test database with:

```bash
docker compose -f apps/api/compose.test.yml up -d
```

Run an app on its own with `npm run dev -w apps/api` or `npm run dev -w apps/ui`.

Both apps use [Rstack CLI](https://rstack.rs) for checks, formatting, and tests. The shared lint and format rules live in the root `rstack.config.ts`. Each app's test settings live in its own `rstack.config.ts`.

## Releases

Development happens on `alpha`, and pull requests target it. Pushes to `alpha`, `beta`, and `latest` run [semantic-release](https://github.com/semantic-release/semantic-release), which picks the next version from the conventional commit messages and updates `CHANGELOG.md`, both apps' `package.json` files, and both `product.yml` files. Do not bump versions or push tags by hand.

| Branch   | Publishes                            | Docker tags              |
| -------- | ------------------------------------ | ------------------------ |
| `latest` | Stable releases                      | `1.2.3`, `latest`        |
| `beta`   | Pre-releases such as `1.3.0-beta.1`  | `1.3.0-beta.1`, `beta`   |
| `alpha`  | Pre-releases such as `1.3.0-alpha.1` | `1.3.0-alpha.1`, `alpha` |

Images are published to `ghcr.io/triflarejs/marketplace-api` and `ghcr.io/triflarejs/marketplace-ui`.

## Feedback and Contributing

Open an [issue](https://github.com/triflarejs/marketplace/issues) for a bug or feature request, or send a [pull request](https://github.com/triflarejs/marketplace/pulls) with your change.

## Part of Triflare

Triflare Marketplace is part of [Triflare](https://github.com/triflarejs), building TypeScript tools for developers. See the [other products](https://github.com/triflarejs).
