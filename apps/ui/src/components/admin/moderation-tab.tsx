import { ShieldAlertIcon, UserXIcon } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { toast } from "sonner"

import {
  EmptyState,
  ErrorState,
  LoadingRows,
} from "@/components/common/async-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAsync } from "@/hooks/use-async"
import { formatDate } from "@/lib/format"
import { adminKeys } from "@/lib/preload"
import { errorMessage, th } from "@/lib/registry"

export function ModerationTab() {
  const [pending, setPending] = useState<string | null>(null)
  const overview = useAsync(
    (signal) => th.admin.getModeration({ signal }),
    [],
    adminKeys.moderation
  )

  async function release(namespace: string, id: string) {
    setPending(`${namespace}/${id}`)
    try {
      await th.admin.releaseExtension(namespace, id)
      toast.success(`@${namespace}/${id} is public again.`)
      overview.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  async function restore(namespace: string) {
    setPending(namespace)
    try {
      await th.admin.restoreUser(namespace)
      toast.success(`@${namespace} can sign in again.`)
      overview.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(null)
    }
  }

  if (overview.status === "error") {
    return (
      <ErrorState
        message={overview.error ?? "We couldn’t load the moderation state."}
        onRetry={overview.reload}
      />
    )
  }

  if (overview.status === "loading" || !overview.data) {
    return <LoadingRows rows={3} />
  }

  const { held, suspended } = overview.data

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-medium">Held extensions</h2>
          <p className="text-sm text-muted-foreground">
            A held extension is hidden from search, downloads, and badges, and
            its owners cannot publish or change access. Lift a hold here, or
            open an extension page and choose Hold extension to place one on
            hold.
          </p>
        </div>
        {held.length === 0 ? (
          <EmptyState
            title="No extensions on hold"
            description="Open an extension page and choose Hold extension when it needs to come down while you review it."
          />
        ) : (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {held.map((entry) => {
              const key = `${entry.namespace}/${entry.id}`
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldAlertIcon className="size-4 text-destructive" />
                      <Link
                        to={`/@${entry.namespace}/${entry.id}`}
                        className="font-medium hover:underline"
                      >
                        {entry.name}
                      </Link>
                      <span className="font-mono text-xs text-muted-foreground">
                        @{entry.namespace}/{entry.id}
                      </span>
                      {entry.until ? (
                        <Badge variant="outline">
                          until {formatDate(entry.until)}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm">{entry.reason}</p>
                    <p className="mt-1 text-2xs text-muted-foreground">
                      Held by {entry.heldBy ? `@${entry.heldBy}` : "an admin"} ·{" "}
                      {formatDate(entry.heldAt)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending !== null}
                    onClick={() => void release(entry.namespace, entry.id)}
                  >
                    {pending === key ? "Releasing…" : "Release hold"}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-medium">Suspended accounts</h2>
          <p className="text-sm text-muted-foreground">
            A suspended account cannot sign in or use its tokens. Its published
            extensions stay up until you hold them. Suspend an account from the
            Users tab.
          </p>
        </div>
        {suspended.length === 0 ? (
          <EmptyState
            title="No suspended accounts"
            description="Open the Users tab and choose Suspend next to an account to block it from signing in."
          />
        ) : (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {suspended.map((entry) => (
              <li
                key={entry.namespace}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <UserXIcon className="size-4 text-destructive" />
                    <Link
                      to={`/@${entry.namespace}`}
                      className="font-medium hover:underline"
                    >
                      {entry.displayName}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      @{entry.namespace}
                    </span>
                  </div>
                  <p className="mt-1 text-sm">{entry.reason}</p>
                  <p className="mt-1 text-2xs text-muted-foreground">
                    Suspended by{" "}
                    {entry.suspendedBy ? `@${entry.suspendedBy}` : "an admin"} ·{" "}
                    {formatDate(entry.suspendedAt)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending !== null}
                  onClick={() => void restore(entry.namespace)}
                >
                  {pending === entry.namespace ? "Restoring…" : "Restore"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
