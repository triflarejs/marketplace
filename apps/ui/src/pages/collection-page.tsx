import {
  ArrowDownIcon,
  ArrowUpIcon,
  PencilIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react"
import { useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { toast } from "sonner"

import type { CollectionDetail, CollectionVisibility } from "@/lib/api"

import {
  EmptyState,
  ErrorState,
  LoadingRows,
} from "@/components/common/async-state"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { PageHeader } from "@/components/common/page-header"
import { ExtensionIcon } from "@/components/extensions/extension-icon"
import { NotFoundPage } from "@/pages/not-found-page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import { usePageMeta } from "@/hooks/use-page-meta"
import { formatDate } from "@/lib/format"
import { collectionKey } from "@/lib/preload"
import { errorMessage, th } from "@/lib/registry"

const VISIBILITY_ITEMS = [
  { value: "public", label: "Public" },
  { value: "unlisted", label: "Unlisted" },
  { value: "private", label: "Private" },
]

export function CollectionPage() {
  const { namespace: handle = "", slug = "" } = useParams()
  const namespace = handle.startsWith("@") ? handle.slice(1) : handle

  if (!namespace || !slug) {
    return <NotFoundPage />
  }

  return (
    <CollectionView
      key={`${namespace}/${slug}`}
      namespace={namespace}
      slug={slug}
    />
  )
}

function CollectionView({
  namespace,
  slug,
}: {
  namespace: string
  slug: string
}) {
  const { isAdmin } = useAuth()
  const navigate = useNavigate()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [visibility, setVisibility] = useState<CollectionVisibility>("public")

  const result = useAsync<CollectionDetail>(
    (signal) => th.collections.get(namespace, slug, { signal }),
    [namespace, slug],
    collectionKey(namespace, slug)
  )

  usePageMeta(result.data?.title ?? "Collection")

  if (result.status === "error") {
    if (result.statusCode === 404) {
      return <NotFoundPage />
    }
    return (
      <ErrorState
        message={result.error ?? "We couldn’t load this collection."}
        onRetry={result.reload}
      />
    )
  }

  if (result.status === "loading" || !result.data) {
    return (
      <div className="flex flex-col gap-4">
        <LoadingRows rows={4} />
      </div>
    )
  }

  const collection = result.data

  function openEdit() {
    setTitle(collection.title)
    setDescription(collection.description)
    setVisibility(collection.visibility)
    setEditOpen(true)
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault()
    const clean = title.trim()
    if (!clean) {
      return
    }
    setPending(true)
    try {
      await th.collections.update(namespace, slug, {
        title: clean,
        description,
        visibility,
      })
      setEditOpen(false)
      result.reload()
      toast.success("Collection updated.")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function deleteCollection() {
    setPending(true)
    try {
      await th.collections.delete(namespace, slug)
      toast.success("Collection deleted.")
      void navigate(`/@${namespace}`)
    } catch (error) {
      setPending(false)
      toast.error(errorMessage(error))
    }
  }

  function refForItem(item: CollectionDetail["items"][number]): string | null {
    if (item.extension) {
      return `@${item.extension.namespace}/${item.extension.id}`
    }
    if (item.namespace && item.id) {
      return `@${item.namespace}/${item.id}`
    }
    return null
  }

  async function reorder(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= collection.items.length) {
      return
    }
    const refs = collection.items.map(refForItem)
    if (refs.some((ref) => ref === null)) {
      return
    }
    const ordered = [...(refs as string[])]
    const moved = ordered[index]
    ordered[index] = ordered[target]
    ordered[target] = moved
    setPending(true)
    try {
      await th.collections.reorder(namespace, slug, ordered)
      result.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function removeItem(item: CollectionDetail["items"][number]) {
    const ext = item.extension
    const extNamespace = ext?.namespace ?? item.namespace
    const extId = ext?.id ?? item.id
    if (!extNamespace || !extId) {
      return
    }
    setPending(true)
    try {
      await th.collections.removeItem(namespace, slug, extNamespace, extId)
      result.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function toggleFeatured() {
    setPending(true)
    try {
      await th.collections.feature(namespace, slug, !collection.featured)
      result.reload()
      toast.success(
        collection.featured
          ? "Removed from featured collections."
          : "Featured on the home page."
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`@${namespace}`}
        title={collection.title}
        description={
          collection.description ||
          "A collection of extensions on this registry."
        }
        actions={
          collection.canEdit ? (
            <>
              <Button variant="outline" onClick={openEdit}>
                <PencilIcon /> Edit
              </Button>
              <Button
                variant="outline"
                onClick={() => setDeleteOpen(true)}
                disabled={pending}
              >
                <Trash2Icon /> Delete
              </Button>
            </>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {collection.visibility !== "public" ? (
          <Badge variant="outline">{collection.visibility}</Badge>
        ) : null}
        {collection.featured ? (
          <Badge variant="secondary">
            <StarIcon /> Featured
          </Badge>
        ) : null}
        <span>
          {collection.items.length}{" "}
          {collection.items.length === 1 ? "extension" : "extensions"}
        </span>
        <span aria-hidden="true">·</span>
        <span>Updated {formatDate(collection.updatedAt)}</span>
        {isAdmin ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => void toggleFeatured()}
            disabled={pending}
          >
            <StarIcon />
            {collection.featured ? "Remove from featured" : "Feature on home"}
          </Button>
        ) : null}
      </div>

      {collection.items.length === 0 ? (
        <EmptyState
          title="This collection is empty"
          description={
            collection.canEdit
              ? "Open an extension and use “Add to collection” to put it here."
              : "Nothing has been added to this collection yet."
          }
          action={
            collection.canEdit ? (
              <Link to="/explore" className="text-sm hover:underline">
                Browse extensions
              </Link>
            ) : undefined
          }
        />
      ) : (
        <ol className="divide-y overflow-hidden rounded-lg border">
          {collection.items.map((item, index) => {
            const extension = item.extension
            return (
              <li
                key={
                  extension
                    ? `${extension.namespace}/${extension.id}`
                    : `removed-${item.namespace}/${item.id}`
                }
                className="flex items-stretch hover:bg-muted/40"
              >
                {extension ? (
                  <Link
                    to={`/@${extension.namespace}/${extension.id}`}
                    className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5"
                  >
                    <span className="mt-1 w-5 shrink-0 font-mono text-2xs text-muted-foreground">
                      {index + 1}
                    </span>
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
                        v{extension.version}
                        {item.note ? ` · ${item.note}` : ""}
                      </p>
                    </div>
                  </Link>
                ) : (
                  <div className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5">
                    <span className="mt-1 w-5 shrink-0 font-mono text-2xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-muted-foreground">
                        This extension is no longer available.
                      </p>
                      <p className="font-mono text-2xs text-muted-foreground">
                        @{item.namespace}/{item.id}
                      </p>
                    </div>
                  </div>
                )}
                {collection.canEdit ? (
                  <div className="flex items-center gap-0.5 p-2">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${extension?.name ?? "item"} up`}
                      disabled={pending || index === 0}
                      onClick={() => void reorder(index, -1)}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${extension?.name ?? "item"} down`}
                      disabled={
                        pending || index === collection.items.length - 1
                      }
                      onClick={() => void reorder(index, 1)}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${extension?.name ?? "item"} from collection`}
                      disabled={pending}
                      onClick={() => void removeItem(item)}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit collection</DialogTitle>
            <DialogDescription>
              Change how this collection appears and who can see it.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="collection-title">Title</Label>
              <Input
                id="collection-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={80}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="collection-description">Description</Label>
              <Textarea
                id="collection-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={400}
                rows={3}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="collection-visibility">Visibility</Label>
              <Select
                items={VISIBILITY_ITEMS}
                value={visibility}
                onValueChange={(value) =>
                  setVisibility(value as CollectionVisibility)
                }
              >
                <SelectTrigger id="collection-visibility" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VISIBILITY_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditOpen(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${collection.title}?`}
        description="The collection is removed. The extensions in it stay published."
        confirmLabel="Delete permanently"
        confirmPhrase={`@${namespace}/${slug}`}
        destructive
        pending={pending}
        onConfirm={() => void deleteCollection()}
      />
    </div>
  )
}
