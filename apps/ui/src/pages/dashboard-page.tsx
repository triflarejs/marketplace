import {
  ArrowUpRightIcon,
  BellIcon,
  BookmarkIcon,
  CheckIcon,
  FolderIcon,
  PlusIcon,
  SettingsIcon,
  UploadIcon,
} from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { toast } from "sonner"

import type {
  CollectionSummary,
  CollectionVisibility,
  ExtensionSummary,
  FollowedExtension,
  FollowedItem,
  FollowedUser,
} from "@/lib/api"

import {
  EmptyState,
  ErrorState,
  LoadingRows,
} from "@/components/common/async-state"
import { ButtonLink } from "@/components/common/button-link"
import { PageHeader } from "@/components/common/page-header"
import { ExtensionRow } from "@/components/extensions/extension-row"
import { VersionStatusBadge } from "@/components/extensions/version-status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import {
  formatDate,
  formatNumber,
  formatRelative,
  humanizeKind,
} from "@/lib/format"
import { dashboardKey } from "@/lib/preload"
import { extend } from "@/lib/product"
import { cursorFrom, errorMessage, th } from "@/lib/registry"
import { useSaved } from "@/lib/saved"

/** How many of the publisher's extensions the dashboard lists. */
const VISIBLE_EXTENSIONS = 6

async function countVersions(
  namespace: string,
  id: string,
  status: "pending" | "rejected",
  signal: AbortSignal
): Promise<number> {
  try {
    const page = await th.extensions.versions.list(namespace, id, {
      status,
      limit: 50,
      signal,
    })
    return page.data.length
  } catch {
    // A refused or failed count is not worth an error state on the dashboard.
    return 0
  }
}

export function DashboardPage() {
  const { user, isAdmin } = useAuth()
  const saved = useSaved()
  const [collectionTitle, setCollectionTitle] = useState("")
  const [collectionVisibility, setCollectionVisibility] =
    useState<CollectionVisibility>("public")
  const [creatingCollection, setCreatingCollection] = useState(false)

  const myCollections = useAsync<CollectionSummary[]>(
    async (signal) => {
      if (!user) {
        return []
      }
      const page = await th.collections.list({
        mine: true,
        limit: 50,
        signal,
      })
      return page.data
    },
    [user?.namespace]
  )

  const following = useAsync<FollowedItem[]>(
    async (signal) => {
      if (!user) return []
      const page = await th.follows.list({ limit: 50, signal })
      return page.data
    },
    [user?.namespace]
  )

  async function stopFollowing(item: FollowedItem) {
    try {
      if (item.kind === "extension") {
        const target = item.target as FollowedExtension
        await th.extensions.unfollow(target.namespace, target.id)
      } else {
        const target = item.target as FollowedUser
        await th.users.unfollow(target.namespace)
      }
      toast.success("Unfollowed.")
      following.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const data = useAsync(
    async (signal) => {
      if (!user) {
        return null
      }

      // The dashboard summary counts every extension the account publishes, so
      // walk the pages instead of reporting only the first screenful.
      const extensions: ExtensionSummary[] = []
      let cursor: string | undefined
      for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
        const page = await th.extensions.list({
          namespace: user.namespace,
          limit: 50,
          sort: "updated",
          cursor,
          signal,
        })
        extensions.push(...page.data)
        cursor = cursorFrom(page._links?.next)
        if (!cursor) {
          break
        }
      }

      const notifications = await th.notifications.list({ limit: 5, signal })
      // A first release has no published address to list it under, so the queue
      // is read by account instead of extension.
      const pending = await th.users.listVersions(user.namespace, {
        status: "pending",
        signal,
      })
      return { extensions, notifications, pending: pending.data }
    },
    [user?.namespace],
    dashboardKey(user?.namespace)
  )

  const listed = data.data?.extensions ?? []
  const pending = data.data?.pending ?? []
  const shown = listed.slice(0, VISIBLE_EXTENSIONS)
  // The registry lists published addresses and has no per-account view of the
  // review queue, so the releases waiting for a moderator are read back one
  // address at a time, for the rows this page actually shows.
  const shownKey = shown
    .map((entry) => `${entry.namespace}/${entry.id}`)
    .join(" ")
  const review = useAsync(
    async (signal) => {
      const entries = await Promise.all(
        shown.map(async (entry) => {
          const [pending, rejected] = await Promise.all([
            countVersions(entry.namespace, entry.id, "pending", signal),
            countVersions(entry.namespace, entry.id, "rejected", signal),
          ])
          return [
            `${entry.namespace}/${entry.id}`,
            { pending, rejected },
          ] as const
        })
      )
      return new Map(entries)
    },
    [shownKey]
  )
  // Account reach is a separate request from the preloaded payload, so a slow
  // rollup never holds up the rest of the dashboard.
  const reach = useAsync(
    async (signal) => {
      if (!user) {
        return null
      }
      return th.users.analytics({ days: 30 }, { signal })
    },
    [user?.namespace]
  )

  if (!user) {
    return null
  }

  const extensions = listed
  const downloads = extensions.reduce(
    (total, entry) => total + Number(entry.downloads ?? 0),
    0
  )
  // A pending first release is still an extension the account has, even though
  // no listing carries it yet.
  const pendingOnly = pending.filter(
    (version) =>
      !extensions.some(
        (entry) =>
          entry.namespace === version.namespace && entry.id === version.id
      )
  )

  async function createCollection(event: React.FormEvent) {
    event.preventDefault()
    if (!user) {
      return
    }
    const title = collectionTitle.trim()
    if (!title) {
      return
    }
    setCreatingCollection(true)
    try {
      const created = await th.collections.create({
        title,
        visibility: collectionVisibility,
      })
      setCollectionTitle("")
      myCollections.reload()
      toast.success(
        `Created @${created.namespace}/${created.slug}. Add extensions from their pages.`
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setCreatingCollection(false)
    }
  }

  async function markAllRead() {
    try {
      await th.notifications.markRead({ all: true })
      data.reload()
      toast.success("Inbox marked read.")
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`@${user.namespace}`}
        title={`Welcome back, ${user.displayName}`}
        description="Manage your extensions, read moderation decisions, and update your account settings."
        actions={
          <>
            <ButtonLink variant="outline" to="/settings">
              <SettingsIcon /> Settings
            </ButtonLink>
            <ButtonLink to="/publish">
              <UploadIcon /> Publish
            </ButtonLink>
          </>
        }
      />

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Last 30 days</h2>
          <p className="text-xs text-muted-foreground">
            Across every extension under @{user.namespace}.
          </p>
        </div>
        {reach.status === "error" ? (
          <ErrorState
            message="Analytics are unavailable."
            onRetry={reach.reload}
          />
        ) : (
          <div className="grid grid-cols-3 divide-x overflow-hidden rounded-lg border">
            {[
              { label: "Views", value: reach.data?.totals.views ?? 0 },
              {
                label: "Impressions",
                value: reach.data?.totals.impressions ?? 0,
              },
              { label: "Downloads", value: reach.data?.totals.downloads ?? 0 },
            ].map((stat) => (
              <div key={stat.label} className="px-4 py-3">
                <p className="text-xs text-muted-foreground">{stat.label}</p>
                <div className="mt-0.5 font-mono text-xl tabular-nums">
                  {reach.status === "loading" ? (
                    <Skeleton className="h-5 w-10" />
                  ) : (
                    formatNumber(stat.value)
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grid grid-cols-2 divide-x overflow-hidden rounded-lg border sm:grid-cols-4">
        {[
          {
            label: "Extensions",
            value: extensions.length + pendingOnly.length,
          },
          { label: "Downloads", value: downloads },
          {
            label: "Unread",
            value: data.data?.notifications.unreadCount ?? 0,
          },
          {
            label: "Saved",
            value: user
              ? (myCollections.data?.find((entry) => entry.slug === "saved")
                  ?.itemCount ?? 0)
              : saved.length,
          },
        ].map((stat) => (
          <div key={stat.label} className="px-4 py-3">
            <p className="text-xs text-muted-foreground">{stat.label}</p>
            <div className="mt-0.5 font-mono text-xl tabular-nums">
              {data.status === "loading" ? (
                <Skeleton className="h-5 w-10" />
              ) : (
                formatNumber(stat.value)
              )}
            </div>
          </div>
        ))}
      </section>

      {isAdmin ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
          <span>
            You have administrator access. The review queue, reports, and
            registry settings are under Administration.
          </span>
          <ButtonLink variant="outline" size="sm" to="/admin">
            Open administration
          </ButtonLink>
        </div>
      ) : null}

      <section id="collections" className="flex scroll-mt-20 flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-lg font-semibold tracking-tight">
              <FolderIcon className="size-4" /> Your collections
            </h2>
            <p className="text-sm text-muted-foreground">
              Group extensions into shareable lists. Open a collection to edit
              it or change its order.
            </p>
          </div>
          <Link
            to="/saved"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            Saved list
          </Link>
        </div>
        <form onSubmit={createCollection} className="flex flex-wrap gap-2">
          <Input
            value={collectionTitle}
            onChange={(event) => setCollectionTitle(event.target.value)}
            placeholder="New collection title"
            aria-label="New collection title"
            maxLength={80}
            className="w-full sm:w-auto sm:max-w-xs sm:flex-1"
          />
          <Select
            value={collectionVisibility}
            onValueChange={(value) =>
              setCollectionVisibility(value as CollectionVisibility)
            }
          >
            <SelectTrigger aria-label="Visibility" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="public">Public</SelectItem>
              <SelectItem value="unlisted">Unlisted</SelectItem>
              <SelectItem value="private">Private</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="submit"
            variant="outline"
            disabled={creatingCollection || !collectionTitle.trim()}
          >
            <PlusIcon /> {creatingCollection ? "Creating…" : "Create"}
          </Button>
        </form>
        {myCollections.status === "error" ? (
          <ErrorState
            message={
              myCollections.error ?? "We couldn’t load your collections."
            }
            onRetry={myCollections.reload}
          />
        ) : myCollections.status === "loading" ? (
          <LoadingRows rows={2} />
        ) : myCollections.data && myCollections.data.length > 0 ? (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {myCollections.data.map((collection) => (
              <li key={`${collection.namespace}/${collection.slug}`}>
                <Link
                  to={
                    collection.slug === "saved"
                      ? "/saved"
                      : `/@${collection.namespace}/collections/${collection.slug}`
                  }
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {collection.title}
                    </p>
                    <p className="font-mono text-2xs text-muted-foreground">
                      @{collection.namespace}/{collection.slug}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {collection.featured ? (
                      <Badge variant="secondary">featured</Badge>
                    ) : null}
                    <Badge variant="outline">{collection.visibility}</Badge>
                    <span className="font-mono text-2xs text-muted-foreground">
                      {collection.itemCount}{" "}
                      {collection.itemCount === 1 ? "item" : "items"}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            No collections yet. Create one above, then use “Add to collection”
            on any extension.
          </p>
        )}
      </section>

      <section id="following" className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Following</h2>
          <p className="text-sm text-muted-foreground">
            Extensions and publishers you follow. New releases, deprecations,
            yanks, and advisories show up in your notifications.
          </p>
        </div>
        {following.status === "error" ? (
          <ErrorState
            message={following.error ?? "We couldn’t load what you follow."}
            onRetry={following.reload}
          />
        ) : following.status === "loading" ? (
          <LoadingRows rows={2} />
        ) : following.data && following.data.length > 0 ? (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {following.data.map((item) => {
              if (item.kind === "extension") {
                const target = item.target as FollowedExtension
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/@${target.namespace}/${target.id}`}
                        className="truncate text-sm font-medium hover:underline"
                      >
                        {target.name}
                      </Link>
                      <p className="font-mono text-2xs text-muted-foreground">
                        @{target.namespace}/{target.id}
                        {target.version ? ` · v${target.version}` : ""}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void stopFollowing(item)}
                    >
                      Unfollow
                    </Button>
                  </li>
                )
              }
              const target = item.target as FollowedUser
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/@${target.namespace}`}
                      className="truncate text-sm font-medium hover:underline"
                    >
                      {target.displayName}
                    </Link>
                    <p className="font-mono text-2xs text-muted-foreground">
                      @{target.namespace}
                      {target.kind === "organization" ? " · organization" : ""}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => void stopFollowing(item)}
                  >
                    Unfollow
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            You do not follow anything yet. Use Follow on an extension page or
            an author profile.
          </p>
        )}
      </section>

      {data.status === "error" ? (
        <ErrorState
          message={data.error ?? "We couldn’t load your dashboard."}
          onRetry={data.reload}
        />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="flex min-w-0 flex-col gap-3">
            {pending.length > 0 ? (
              <div className="mb-2 flex flex-col gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">
                    Waiting for review
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    A moderator decides on these releases before they are
                    listed, including a first release that has no public page
                    yet.
                  </p>
                </div>
                <ul className="divide-y overflow-hidden rounded-lg border">
                  {pending.map((version) => (
                    <li
                      key={`${version.namespace}/${version.id}/${version.version}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <Link
                            to={`/@${version.namespace}/${version.id}/manage?tab=releases`}
                            className="font-medium hover:underline"
                          >
                            {version.name || version.id}
                          </Link>
                          <span className="font-mono text-xs text-muted-foreground">
                            @{version.namespace}/{version.id} · v
                            {version.version}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Uploaded {formatRelative(version.createdAt)}
                          {version.warnings && version.warnings.length > 0
                            ? ` · ${version.warnings.length} to review`
                            : ""}
                        </p>
                      </div>
                      <VersionStatusBadge status={version.status} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">
                  Your extensions
                </h2>
                <p className="text-sm text-muted-foreground">
                  Everything you publish under @{user.namespace}.
                </p>
              </div>
              <ButtonLink variant="ghost" size="sm" to={`/@${user.namespace}`}>
                Public profile
              </ButtonLink>
            </div>
            {data.status === "loading" ? (
              <LoadingRows rows={3} />
            ) : extensions.length === 0 ? (
              <EmptyState
                title={
                  pending.length > 0
                    ? "Nothing published yet"
                    : "You have not published yet"
                }
                description={
                  pending.length > 0
                    ? "Your release is with a moderator. Once it is approved, the extension appears here and on your profile."
                    : `Create a ${extend.name} project and publish it with the CLI, or upload an existing project archive. A first release, or any release with risky patterns, waits for a moderator before it is listed here or in the registry.`
                }
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <ButtonLink to="/developers" variant="outline">
                      Read the developer guide
                    </ButtonLink>
                    <ButtonLink to="/publish">
                      Publish your first extension
                    </ButtonLink>
                  </div>
                }
              />
            ) : (
              <ul className="divide-y overflow-hidden rounded-lg border">
                {shown.map((extension) => (
                  <ExtensionRow
                    key={`${extension.namespace}/${extension.id}`}
                    extension={extension}
                    review={review.data?.get(
                      `${extension.namespace}/${extension.id}`
                    )}
                  />
                ))}
              </ul>
            )}
            {extensions.length > 0 ? (
              <Link
                to={`/@${user.namespace}`}
                className="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
              >
                See all public extensions{" "}
                <ArrowUpRightIcon className="size-3.5" />
              </Link>
            ) : null}
          </section>

          <aside className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-lg font-semibold tracking-tight">
                <BellIcon className="size-4" /> Notifications
              </h2>
              {data.data && data.data.notifications.unreadCount > 0 ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => void markAllRead()}
                >
                  <CheckIcon /> Mark all read
                </Button>
              ) : null}
            </div>
            {data.status === "loading" ? (
              <LoadingRows rows={3} />
            ) : data.data && data.data.notifications.data.length > 0 ? (
              <ul className="divide-y overflow-hidden rounded-lg border">
                {data.data.notifications.data.map((notification) => (
                  <li
                    key={notification.id}
                    className={
                      notification.read
                        ? "px-4 py-3"
                        : "border-l-2 border-l-foreground bg-muted/30 px-4 py-3"
                    }
                  >
                    <p className="text-sm">{notification.message}</p>
                    <p className="mt-1 text-2xs text-muted-foreground">
                      {humanizeKind(notification.kind)} ·{" "}
                      {formatRelative(notification.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                title="No notifications"
                description="Moderation decisions and account notices show up here."
              />
            )}
            <Link
              to="/notifications"
              className="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
            >
              All notifications <ArrowUpRightIcon className="size-3.5" />
            </Link>

            <div className="mt-2 flex flex-col gap-2 rounded-lg border p-4">
              <h2 className="text-sm font-medium">Next steps</h2>
              <Link
                to="/settings?tab=security"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
              >
                <SettingsIcon className="size-4" /> Secure your account
              </Link>
              <Link
                to="/developers"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
              >
                <UploadIcon className="size-4" /> Publish from the command line
              </Link>
              <Link
                to="/saved"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
              >
                <BookmarkIcon className="size-4" /> Open saved extensions
              </Link>
              <p className="mt-1 text-xs text-muted-foreground">
                Member since {formatDate(user.createdAt)}
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
