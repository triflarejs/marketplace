---
title: Run a registry
description: Deploy, host, and manage a Triflare Marketplace instance.
---

# Run a registry

A Triflare Marketplace instance has two server apps and one database:

- The **API** stores accounts, extensions, sources, releases, and settings. It
  also builds extensions when people publish.
- The **web UI** serves the site that people use to browse, publish, and manage
  extensions. It talks to the API through a server-side connection.
- **PostgreSQL** stores the data both apps share.

Both apps are published as container images and are set up from a web setup
screen on their first run.

## What you need

- Docker Engine with Compose v2, or another way to run the two images.
- A PostgreSQL database. The examples use PostgreSQL 16.
- A domain name and a reverse proxy that ends TLS.
- Persistent storage for the database and for each app's data folder.

## Quick start

1. Start the database, the API, and the UI with the Compose example in
   [Deploy](./deploy.md).
2. Open the API's setup screen at `http://127.0.0.1:3000/onboarding` and fill
   in the database URL, public API address, and the other settings.
3. Open the UI's setup screen at `http://127.0.0.1:3001/onboarding` and fill in
   the API addresses and session settings.
4. Put a TLS proxy in front of both apps.
5. Open your site and create the first account. That account becomes the
   administrator.

## Guides

- [Deploy](./deploy.md): images, Compose example, first-run setup, reverse
  proxy, and health checks.
- [Configure](./configure.md): configuration files, registry settings, sign-in
  methods, mail, and build drivers.
- [Manage](./manage.md): administration pages, accounts, review, legal
  documents, backups, updates, and the Extend CLI.
- [Security](./security.md): the build boundary, host hardening, and secrets.
