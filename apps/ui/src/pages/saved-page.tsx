import { Trash2Icon } from "lucide-react"
import { Link } from "react-router"
import { toast } from "sonner"

import type { CollectionDetail } from "@/lib/api"

import {
  EmptyState,
  ErrorState,
  LoadingRows,
} from "@/components/common/async-state"
import { ButtonLink } from "@/components/common/button-link"
import { PageHeader } from "@/components/common/page-header"
import { ExtensionIcon } from "@/components/extensions/extension-icon"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import { formatDate, formatNumber } from "@/lib/format"
import { errorMessage, th } from "@/lib/registry"
import { removeSaved, useSaved } from "@/lib/saved"

export function SavedPage() {
  const { user } = useAuth()
  const local = useSaved()
  const account = useAsync<CollectionDetail | null>(
    async (signal) => {
      if (!user) {
        return null
      }
      try {
        return await th.collections.get(user.namespace, "saved", { signal })
      } catch (error) {
        if ((error as { status?: number })?.status === 404) {
          return null
        }
        throw error
      }
    },
    [user?.namespace]
  )

  const header = (
    <PageHeader
      eyebrow="Your list"
      title="Saved extensions"
      description={
        user
          ? "Saved to your account. Remove an extension here or manage collections from your dashboard."
          : "Saved in this browser for quick access. Sign in to keep the list with your account."
      }
    />
  )

  if (!user) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        {local.length === 0 ? (
          <EmptyState
            title="Nothing saved"
            description="Use the bookmark button on an extension to keep it here."
            action={<ButtonLink to="/explore">Browse extensions</ButtonLink>}
          />
        ) : (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {local.map((extension) => (
              <li
                key={`${extension.namespace}/${extension.id}`}
                className="flex items-stretch hover:bg-muted/40"
              >
                <Link
                  to={`/@${extension.namespace}/${extension.id}`}
                  className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5"
                >
                  <ExtensionIcon
                    name={extension.name}
                    color1={extension.color1}
                    className="mt-0.5"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{extension.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        @{extension.namespace}/{extension.id}
                      </span>
                    </div>
                    <p className="line-clamp-1 text-sm text-muted-foreground">
                      {extension.description || "No description yet."}
                    </p>
                    <p className="font-mono text-2xs text-muted-foreground">
                      v{extension.version} ·{" "}
                      {formatNumber(Number(extension.downloads ?? 0))} downloads
                      · saved {formatDate(extension.savedAt)}
                    </p>
                  </div>
                </Link>
                <div className="flex items-center p-2">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove from saved"
                    onClick={() =>
                      removeSaved(extension.namespace, extension.id)
                    }
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  async function removeFromAccount(
    extensionNamespace: string,
    extensionId: string
  ) {
    if (!user) {
      return
    }
    try {
      await th.collections.removeItem(
        user.namespace,
        "saved",
        extensionNamespace,
        extensionId
      )
      account.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const items = account.data?.items ?? []

  return (
    <div className="flex flex-col gap-6">
      {header}
      {account.status === "error" ? (
        <ErrorState
          message={account.error ?? "We couldn’t load your saved extensions."}
          onRetry={account.reload}
        />
      ) : account.status === "loading" ? (
        <LoadingRows rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing saved"
          description="Use the bookmark button on an extension to keep it here."
          action={<ButtonLink to="/explore">Browse extensions</ButtonLink>}
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border">
          {items.map((item) => {
            const extension = item.extension
            const removedKey = `${item.namespace}/${item.id}`
            const key = extension
              ? `${extension.namespace}/${extension.id}`
              : `removed-${removedKey}`
            if (!extension) {
              return (
                <li
                  key={key}
                  className="flex items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">
                      This extension is no longer available.
                    </p>
                    <p className="font-mono text-2xs text-muted-foreground">
                      @{removedKey}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove from saved"
                    onClick={() =>
                      void removeFromAccount(
                        item.namespace ?? "",
                        item.id ?? ""
                      )
                    }
                  >
                    <Trash2Icon />
                  </Button>
                </li>
              )
            }
            return (
              <li key={key} className="flex items-stretch hover:bg-muted/40">
                <Link
                  to={`/@${extension.namespace}/${extension.id}`}
                  className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5"
                >
                  <ExtensionIcon
                    name={extension.name}
                    color1={extension.color1}
                    className="mt-0.5"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{extension.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        @{extension.namespace}/{extension.id}
                      </span>
                    </div>
                    <p className="line-clamp-1 text-sm text-muted-foreground">
                      {extension.description || "No description yet."}
                    </p>
                    <p className="font-mono text-2xs text-muted-foreground">
                      v{extension.version} ·{" "}
                      {formatNumber(Number(extension.downloads ?? 0))} downloads
                      {item.note ? ` · ${item.note}` : ""}
                    </p>
                  </div>
                </Link>
                <div className="flex items-center p-2">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove from saved"
                    onClick={() =>
                      void removeFromAccount(extension.namespace, extension.id)
                    }
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">
        <Link to="/dashboard#collections" className="hover:text-foreground">
          Manage your collections
        </Link>
      </p>
    </div>
  )
}
