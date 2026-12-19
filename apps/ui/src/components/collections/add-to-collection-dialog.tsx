import { PlusIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import type { CollectionDetail, CollectionVisibility } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, th } from "@/lib/registry"

const VISIBILITY_ITEMS = [
  { value: "public", label: "Public" },
  { value: "unlisted", label: "Unlisted" },
  { value: "private", label: "Private" },
]

export function AddToCollectionDialog({
  open,
  onOpenChange,
  namespace,
  extensionId,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  namespace: string
  extensionId: string
  onChanged?: () => void
}) {
  const [collections, setCollections] = useState<CollectionDetail[] | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [title, setTitle] = useState("")
  const [visibility, setVisibility] = useState<CollectionVisibility>("public")
  const [creating, setCreating] = useState(false)
  const ref = `@${namespace}/${extensionId}`

  useEffect(() => {
    if (!open) {
      return
    }
    const controller = new AbortController()
    setCollections(null)
    setError(null)
    th.collections
      .list({ mine: true, limit: 50, signal: controller.signal })
      .then(async (page) => {
        const details = await Promise.all(
          page.data.map((entry) =>
            th.collections
              .get(entry.namespace, entry.slug, { signal: controller.signal })
              .catch(() => null)
          )
        )
        if (!controller.signal.aborted) {
          setCollections(
            details.filter((row): row is CollectionDetail => !!row)
          )
        }
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setError(errorMessage(loadError))
        }
      })
    return () => controller.abort()
  }, [open])

  async function reload() {
    const page = await th.collections.list({ mine: true, limit: 50 })
    const details = await Promise.all(
      page.data.map((entry) =>
        th.collections.get(entry.namespace, entry.slug).catch(() => null)
      )
    )
    setCollections(details.filter((row): row is CollectionDetail => !!row))
  }

  async function toggle(collection: CollectionDetail, checked: boolean) {
    const key = `${collection.namespace}/${collection.slug}`
    setBusy(key)
    try {
      if (checked) {
        await th.collections.addItem(collection.namespace, collection.slug, ref)
      } else {
        await th.collections.removeItem(
          collection.namespace,
          collection.slug,
          namespace,
          extensionId
        )
      }
      await reload()
      onChanged?.()
    } catch (toggleError) {
      toast.error(errorMessage(toggleError))
    } finally {
      setBusy(null)
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault()
    const clean = title.trim()
    if (!clean) {
      return
    }
    setCreating(true)
    try {
      const created = await th.collections.create({ title: clean, visibility })
      await th.collections.addItem(created.namespace, created.slug, ref)
      setTitle("")
      await reload()
      onChanged?.()
      toast.success(`Added to ${created.title}.`)
    } catch (createError) {
      toast.error(errorMessage(createError))
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add to collection</DialogTitle>
          <DialogDescription>
            Pick one or more collections for @{namespace}/{extensionId}.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : collections === null ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : collections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            You have no collections yet. Create one below.
          </p>
        ) : (
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {collections.map((collection) => {
              const key = `${collection.namespace}/${collection.slug}`
              const checked = collection.items.some(
                (item) =>
                  item.extension?.namespace === namespace &&
                  item.extension?.id === extensionId
              )
              return (
                <li key={key}>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-2 hover:bg-muted/60">
                    <Checkbox
                      checked={checked}
                      disabled={busy !== null}
                      onCheckedChange={(value) =>
                        void toggle(collection, value === true)
                      }
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm">
                        {collection.title}
                      </span>
                      <span className="block font-mono text-2xs text-muted-foreground">
                        @{collection.namespace}/{collection.slug} ·{" "}
                        {collection.visibility}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        <form onSubmit={create} className="flex flex-col gap-2 border-t pt-3">
          <Label htmlFor="new-collection-title" className="text-xs">
            New collection
          </Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="new-collection-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Collection title"
              maxLength={80}
            />
            <Select
              items={VISIBILITY_ITEMS}
              value={visibility}
              onValueChange={(value) =>
                setVisibility(value as CollectionVisibility)
              }
            >
              <SelectTrigger aria-label="Visibility" className="w-full sm:w-28">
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
            <Button
              type="submit"
              className="w-full sm:w-auto"
              disabled={creating || !title.trim()}
            >
              <PlusIcon /> {creating ? "Creating…" : "Create"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
