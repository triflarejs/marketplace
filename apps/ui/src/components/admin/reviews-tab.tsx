import { EyeIcon, EyeOffIcon, ShieldCheckIcon } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { toast } from "sonner"

import type { Review, SourceReviewEntry } from "@/lib/api"

import { ErrorState, LoadingRows } from "@/components/common/async-state"
import { UserAvatar } from "@/components/common/user-avatar"
import { StarRating } from "@/components/extensions/star-rating"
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
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useAsync } from "@/hooks/use-async"
import { formatDate } from "@/lib/format"
import { errorMessage, th } from "@/lib/registry"

const HIDDEN_FILTERS = [
  { value: "all", label: "All reviews" },
  { value: "false", label: "Visible only" },
  { value: "true", label: "Hidden only" },
] as const

const SOURCE_FILTERS = [
  { value: "pending", label: "Awaiting review" },
  { value: "reviewed", label: "Reviewed" },
  { value: "flagged", label: "Flagged" },
] as const

export function AdminReviewsTab() {
  const [hiddenFilter, setHiddenFilter] =
    useState<(typeof HIDDEN_FILTERS)[number]["value"]>("all")
  const [sourceFilter, setSourceFilter] =
    useState<(typeof SOURCE_FILTERS)[number]["value"]>("pending")
  const [target, setTarget] = useState<SourceReviewEntry | null>(null)
  const [status, setStatus] = useState<"reviewed" | "flagged">("reviewed")
  const [note, setNote] = useState("")
  const [pending, setPending] = useState(false)

  const reviews = useAsync(
    (signal) =>
      th.admin.listReviews({
        hidden: hiddenFilter === "all" ? undefined : hiddenFilter === "true",
        limit: 30,
        signal,
      }),
    [hiddenFilter]
  )
  const sourceReviews = useAsync(
    (_signal) => th.admin.listSourceReviews(sourceFilter),
    [sourceFilter]
  )

  async function toggleHidden(review: Review) {
    try {
      await th.admin.moderateReview(review.id, !review.hidden)
      toast.success(
        review.hidden ? "Review is visible again." : "Review hidden."
      )
      reviews.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function submitSourceReview(event: React.FormEvent) {
    event.preventDefault()
    if (!target) return
    setPending(true)
    try {
      await th.admin.reviewSourceDigest(target.digest, {
        status,
        note: note.trim(),
      })
      toast.success(
        status === "reviewed" ? "Source marked reviewed." : "Source flagged."
      )
      setTarget(null)
      setNote("")
      sourceReviews.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-medium">Reviews</h2>
            <p className="text-sm text-muted-foreground">
              Hide reviews that break the rules. Hidden reviews leave the public
              list and the extension’s average rating.
            </p>
          </div>
          <Select
            items={HIDDEN_FILTERS.map((entry) => ({ ...entry }))}
            value={hiddenFilter}
            onValueChange={(value) =>
              setHiddenFilter(
                (value as (typeof HIDDEN_FILTERS)[number]["value"]) ?? "all"
              )
            }
          >
            <SelectTrigger aria-label="Filter reviews" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HIDDEN_FILTERS.map((entry) => (
                <SelectItem key={entry.value} value={entry.value}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {reviews.status === "error" ? (
          <ErrorState
            message={reviews.error ?? "We couldn’t load reviews."}
            onRetry={reviews.reload}
          />
        ) : reviews.status === "loading" ? (
          <LoadingRows rows={3} />
        ) : reviews.data && reviews.data.data.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {reviews.data.data.map((review) => (
              <li
                key={review.id}
                className="flex flex-col gap-2 rounded-lg border p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <UserAvatar
                      name={review.author.displayName}
                      src={review.author.avatarUrl}
                      size="sm"
                    />
                    <span className="font-medium">
                      {review.author.displayName}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      @{review.author.namespace}
                    </span>
                    <StarRating value={review.rating} />
                    {review.extension.namespace && review.extension.id ? (
                      <Link
                        to={`/@${review.extension.namespace}/${review.extension.id}#reviews`}
                        className="font-mono hover:underline"
                      >
                        @{review.extension.namespace}/{review.extension.id}
                      </Link>
                    ) : null}
                    {review.hidden ? (
                      <Badge variant="destructive">Hidden</Badge>
                    ) : null}
                  </div>
                  <span className="text-2xs text-muted-foreground">
                    {formatDate(review.updatedAt)}
                  </span>
                </div>
                {review.body ? (
                  <p className="text-sm whitespace-pre-wrap">{review.body}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">No text.</p>
                )}
                <div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void toggleHidden(review)}
                  >
                    {review.hidden ? <EyeIcon /> : <EyeOffIcon />}
                    {review.hidden ? "Unhide" : "Hide review"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
            No reviews match this filter.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-medium">Source review</h2>
            <p className="text-sm text-muted-foreground">
              Mark a source archive as reviewed or flagged. The mark follows the
              archive digest, so every release with the same source shows it.
            </p>
          </div>
          <Select
            items={SOURCE_FILTERS.map((entry) => ({ ...entry }))}
            value={sourceFilter}
            onValueChange={(value) =>
              setSourceFilter(
                (value as (typeof SOURCE_FILTERS)[number]["value"]) ?? "pending"
              )
            }
          >
            <SelectTrigger aria-label="Filter source reviews" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SOURCE_FILTERS.map((entry) => (
                <SelectItem key={entry.value} value={entry.value}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {sourceReviews.status === "error" ? (
          <ErrorState
            message={sourceReviews.error ?? "We couldn’t load source reviews."}
            onRetry={sourceReviews.reload}
          />
        ) : sourceReviews.status === "loading" ? (
          <LoadingRows rows={3} />
        ) : sourceReviews.data && sourceReviews.data.data.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {sourceReviews.data.data.map((entry) => (
              <li
                key={entry.digest}
                className="flex flex-col gap-2 rounded-lg border p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge
                      variant={
                        entry.status === "flagged" ? "destructive" : "outline"
                      }
                    >
                      {entry.status}
                    </Badge>
                    {entry.namespace && entry.extensionId ? (
                      <Link
                        to={`/@${entry.namespace}/${entry.extensionId}/source${entry.version ? `?version=${encodeURIComponent(entry.version)}` : ""}`}
                        className="font-mono hover:underline"
                      >
                        @{entry.namespace}/{entry.extensionId}
                        {entry.version ? `@${entry.version}` : ""}
                      </Link>
                    ) : null}
                    <span className="font-mono text-muted-foreground">
                      {entry.digest.slice(0, 16)}…
                    </span>
                  </div>
                  {entry.reviewedAt ? (
                    <span className="text-2xs text-muted-foreground">
                      Reviewed by @{entry.reviewedBy ?? "unknown"} ·{" "}
                      {formatDate(entry.reviewedAt)}
                    </span>
                  ) : null}
                </div>
                {entry.note ? (
                  <p className="text-sm whitespace-pre-wrap">{entry.note}</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setTarget(entry)
                      setStatus("reviewed")
                      setNote(entry.note ?? "")
                    }}
                  >
                    <ShieldCheckIcon /> Mark reviewed
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setTarget(entry)
                      setStatus("flagged")
                      setNote(entry.note ?? "")
                    }}
                  >
                    Flag source
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
            No source archives match this filter.
          </p>
        )}
      </section>

      <Dialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {status === "reviewed" ? "Mark source reviewed" : "Flag source"}
            </DialogTitle>
            <DialogDescription>
              The mark is stored against digest {target?.digest.slice(0, 16)}…
              and appears on every version with that source.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitSourceReview} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="source-review-note">Note</Label>
              <Textarea
                id="source-review-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="What you checked, or what needs attention."
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save mark"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
