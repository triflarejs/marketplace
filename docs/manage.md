---
title: Manage
description: Administer accounts and submissions, back up data, and update the server.
---

# Manage

## Administration pages

Sign in as an administrator and open **Administration** from the account menu.
It has these tabs:

- **Users** lists accounts. Open the menu on an account to edit its profile,
  set its storage limit, make it an administrator or remove that role, or
  delete it. Deleting an account removes everything only that account
  published and cannot be undone.
- **Review queue** shows releases that wait for a moderator. A first release,
  or any release the scan flags, waits here. Open the source and warnings,
  then approve it or reject it with a note for the author.
- **Reports** shows reports people filed. Read the report and the extension,
  then resolve or dismiss it. An internal note is optional. Open reports about
  an extension or an account also offer **Take action** to hold the extension,
  yank one release, or suspend the account without leaving the queue.
- **Moderation** lists held extensions and suspended accounts. Release a hold
  to make the extension public again, or restore an account so it can sign in
  again.
- **Audit log** lists administrative actions in time order.
- **Drivers** changes sign-in, mail, build, and other drivers. See
  [Configure](./configure.md#drivers).
- **Outbox** lists mail the registry tried to send. Filter by status, open a
  message to read its body, and send a failed one again. Treat message bodies
  as sensitive; they can contain one-time links.
- **Registry** changes registry settings, sends a broadcast notification, and
  shows usage data. See [Configure](./configure.md#registry-settings).
- **Legal** edits the Terms of Service and Privacy Policy in markdown. Saving a
  document raises its version, and accounts must accept the new version before
  they publish again. Once a privacy policy is published, new accounts must
  accept it to sign up.

Add a second administrator in **Users** before you remove the administrator
role from your own account.

## Holds and suspension

A hold hides an extension from search, listings, downloads, badges, and the
feed. Its owners still see the page with the reason, and they cannot publish,
change tags, owners, or transfers, or delete it while it is held. A hold can
have an end time; when it passes, the hold stops applying at once and the next
maintenance pass clears the row, writes an audit entry, and notifies the
owners. Holding is separate from yanking a single release, which moves that
release to `yanked` with a reason.

Suspending an account blocks sign-in and revokes its sessions and automation
tokens. Its published extensions stay up until you hold them. You cannot
suspend your own account or another admin; remove the admin role first.

## Test publishing with the Extend CLI

The Extend CLI is the normal way authors build and publish extensions. Use it
to check the full publish path after setup or an update.

Install the CLI and sign in against your registry:

```sh
npm install -g @triflarejs/extend
extend login --url https://registry.example.com/v1
```

The CLI opens a browser page to approve the sign-in, so the **Device code**
driver must be enabled and its approval page must point at
`https://registry.example.com/device`. Create an account in the web UI first,
or run `extend signup --url https://registry.example.com/v1` while
registration is open.

Publish from an extension project folder:

```sh
extend publish --url https://registry.example.com/v1
```

A first release, and any release with flagged patterns, goes to the review
queue. Approve it there and check that the extension page and install link
work.

## Backups

Back up three things together:

1. The PostgreSQL database.
2. The API data volume (`/app/data`): configuration, published files, sources,
   and generated keys.
3. The UI data volume (`/app/data`): the UI configuration.

Losing the API data volume loses the published extensions even if the database
survives.

With the Compose example, dump the database:

```sh
docker compose exec db pg_dump -U triflare triflare > backup.sql
```

Copy each volume with a temporary container. Replace `marketplace` with your
Compose project name if you changed it:

```sh
docker run --rm -v marketplace_api-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/api-data.tar.gz -C /data .
docker run --rm -v marketplace-ui-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/ui-data.tar.gz -C /data .
```

Store the database dump and both archives together and keep them private.
Include the `.env` database password in your secret store, not in the backup
folder.

To restore, stop the API and UI, restore the database dump and unpack the
volumes into place, then start the services again. Test a restore on a
separate stack before you need it.

## Updates

The API applies pending database migrations at boot.

1. Back up first.
2. Pull the new images and recreate the containers:

   ```sh
   docker compose pull
   docker compose up -d
   ```

3. Check the API log and open the site. Sign in as an administrator and check
   **Administration → Drivers** and **Registry**.

Migrations are not undone by starting an older image. If you need to roll
back, restore the backup you took before the update. Pin exact version tags if
you want updates to happen only when you choose them.

## Routine maintenance

The API cleans up after itself in the background:

- Download events, analytics events, and mail outbox entries older than their
  retention windows are deleted.
- Orphaned published files are removed.
- Stored files are checked against their recorded hashes and problems show in
  the usage metrics.

Set the retention windows in **Administration → Registry**. Delete accounts
and releases you no longer need from the web UI, and watch disk use in your
host monitoring. The API data folder holds the published files and sources, so
it grows with each release.
