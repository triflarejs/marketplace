import { StarIcon } from "lucide-react"

import { cn } from "@/lib/utils"

export function StarRating({
  value,
  count,
  size = "sm",
  className,
}: {
  value: number | null | undefined
  count?: number
  size?: "sm" | "md"
  className?: string
}) {
  const rating = value ?? 0
  const label =
    count !== undefined
      ? `Rated ${rating.toFixed(1)} out of 5 from ${count} ${count === 1 ? "review" : "reviews"}`
      : `Rated ${rating.toFixed(1)} out of 5`
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("inline-flex items-center gap-1", className)}
    >
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((index) => (
          <StarIcon
            key={index}
            className={cn(
              size === "md" ? "size-4" : "size-3",
              index <= Math.round(rating)
                ? "fill-current text-primary"
                : "text-muted-foreground/40"
            )}
          />
        ))}
      </span>
      {count !== undefined ? (
        <span className="text-xs text-muted-foreground">
          {rating.toFixed(1)} ({count})
        </span>
      ) : null}
    </span>
  )
}

export function StarInput({
  value,
  onChange,
  id,
}: {
  value: number
  onChange: (value: number) => void
  id?: string
}) {
  return (
    <div
      id={id}
      role="group"
      aria-label="Rating"
      className="inline-flex items-center gap-0.5"
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
          aria-pressed={value === star}
          onClick={() => onChange(star)}
          className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <StarIcon
            className={cn(
              "size-5",
              star <= value
                ? "fill-current text-primary"
                : "text-muted-foreground/40"
            )}
          />
        </button>
      ))}
    </div>
  )
}
