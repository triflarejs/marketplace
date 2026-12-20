import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { toast } from "sonner"

import type { Review } from "@/lib/api"

import { ErrorState, LoadingRows } from "@/components/common/async-state"
import { ReportDialog } from "@/components/common/report-dialog"
import { UserAvatar } from "@/components/common/user-avatar"
import { StarInput, StarRating } from "@/components/extensions/star-rating"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import { formatRelative } from "@/lib/format"
import { cursorFrom, errorMessage, th } from "@/lib/registry"

export function ReviewsSection({
  namespace,
  id,
  isOwner,
  onChanged,
}: {
  namespace: string
  id: string
  isOwner: boolean
  onChanged?: () => void
}) {
  const { user } = useAuth()
  const [cursor, setCursor] = useState<string | null>(null)
  const [backStack, setBackStack] = useState<Array<string | null>>([])
  const [rating, setRating] = useState(0)
  const [body, setBody] = useState("")
  const [draftFor, setDraftFor] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const result = useAsync(
    (signal) =>
      th.extensions.reviews.list(namespace, id, {
        limit: 20,
        cursor: cursor ?? undefined,
        signal,
      }),
    [namespace, id, cursor, user?.namespace]
  )

  const page = result.data
  const viewerReview = page?.viewerReview ?? null
  const reviews = page?.data ?? []
  const nextCursor = page ? cursorFrom(page._links.next) : undefined

  function startEdit(review: Review) {
    setDraftFor(review.id)
    setRating(review.rating)
    setBody(review.body)
  }

  function resetDraft() {
    setDraftFor(null)
    setRating(0)
    setBody("")
  }

  async function submitReview(event: React.FormEvent) {
    event.preventDefault()
    if (rating < 1) {
      toast.error("Choose a star rating first.")
      return
    }
    setPending(true)
    try {
      if (viewerReview) {
        await th.extensions.reviews.updateMine(namespace, id, {
          rating,
          body: body.trim(),
        })
        toast.success("Review updated.")
      } else {
        await th.extensions.reviews.create(namespace, id, {
          rating,
          body: body.trim(),
        })
        toast.success("Review posted.")
      }
      resetDraft()
      setCursor(null)
      setBackStack([])
      result.reload()
      onChanged?.()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function deleteReview() {
    setPending(true)
    try {
      await th.extensions.reviews.deleteMine(namespace, id)
      toast.success("Review deleted.")
      resetDraft()
      setCursor(null)
      setBackStack([])
      result.reload()
      onChanged?.()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <section id="reviews" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Reviews</h2>
          <p className="text-sm text-muted-foreground">
            {page && page.summary.count > 0
              ? `${page.summary.count} ${page.summary.count === 1 ? "review" : "reviews"}. Signed-in accounts can review extensions they do not own.`
              : "No reviews yet. Signed-in accounts can review extensions they do not own."}
          </p>
        </div>
        {page && page.summary.count > 0 ? (
          <StarRating
            value={page.summary.average}
            count={page.summary.count}
            size="md"
          />
        ) : null}
      </div>

      {user && !isOwner ? (
        <form
          onSubmit={submitReview}
          className="flex flex-col gap-3 rounded-lg border p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="review-rating">
              {viewerReview ? "Your review" : "Write a review"}
            </Label>
            <StarInput id="review-rating" value={rating} onChange={setRating} />
          </div>
          {viewerReview?.hidden ? (
            <p className="text-xs text-muted-foreground">
              A moderator hid this review. Editing it does not make it public
              again.
            </p>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="review-body" className="sr-only">
              Review text
            </Label>
            <Textarea
              id="review-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="What worked well, and what didn’t? (optional)"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending
                ? "Saving…"
                : viewerReview
                  ? "Update review"
                  : "Post review"}
            </Button>
            {viewerReview ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void deleteReview()}
                disabled={pending}
              >
                <Trash2Icon /> Delete
              </Button>
            ) : null}
          </div>
        </form>
      ) : user && isOwner ? (
        <p className="text-xs text-muted-foreground">
          Owners cannot review their own extension.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          <Link to="/login" className="text-foreground hover:underline">
            Sign in
          </Link>{" "}
          to write a review.
        </p>
      )}

      {result.status === "error" ? (
        <ErrorState
          message={result.error ?? "We couldn’t load reviews."}
          onRetry={result.reload}
        />
      ) : result.status === "loading" && reviews.length === 0 ? (
        <LoadingRows rows={2} />
      ) : reviews.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No reviews yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {reviews.map((review) => (
            <li
              key={review.id}
              className="flex flex-col gap-2 rounded-lg border p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserAvatar
                    name={review.author.displayName}
                    src={review.author.avatarUrl}
                    size="sm"
                  />
                  <div className="flex flex-col">
                    <Link
                      to={`/@${review.author.namespace}`}
                      className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
                    >
                      {review.author.displayName}
                      {review.author.verified ? (
                        <Badge variant="secondary">Verified</Badge>
                      ) : null}
                    </Link>
                    <span className="font-mono text-2xs text-muted-foreground">
                      @{review.author.namespace}
                    </span>
                  </div>
                </div>
                <StarRating value={review.rating} />
              </div>
              {review.body ? (
                <p className="text-sm whitespace-pre-wrap">{review.body}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
                <span>{formatRelative(review.updatedAt)}</span>
                {review.mine ? (
                  <>
                    <Badge variant="outline">Your review</Badge>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => startEdit(review)}
                    >
                      {draftFor === review.id ? "Editing" : "Edit"}
                    </Button>
                  </>
                ) : user ? (
                  <ReportDialog
                    targetType="review"
                    targetReviewId={review.id}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {backStack.length > 0 || nextCursor ? (
        <div className="flex justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={backStack.length === 0}
            onClick={() => {
              const previous = backStack[backStack.length - 1] ?? null
              setBackStack((stack) => stack.slice(0, -1))
              setCursor(previous)
            }}
          >
            Newer reviews
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!nextCursor}
            onClick={() => {
              if (!nextCursor) return
              setBackStack((stack) => [...stack, cursor])
              setCursor(nextCursor)
            }}
          >
            Older reviews
          </Button>
        </div>
      ) : null}
    </section>
  )
}
