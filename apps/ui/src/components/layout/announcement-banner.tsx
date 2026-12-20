// The instance announcement: one line scrolled across the top of every page,
// for the things an operator cannot expect anyone to read on a status page —
// a maintenance window, a sign-in method that just changed. The native
// marquee element scrolls a series of copies across the banner width, so the
// line stays filled. Users who ask for less motion get the sentence as static,
// wrapping text instead.
// The banner comes from the API, so the link is treated as untrusted: only
// http(s) and same-origin paths are rendered, never `javascript:` or `data:`.
import { createElement, useEffect, useState } from "react"
import type { HTMLAttributes } from "react"

function safeHref(value: string): string | null {
  if (value.startsWith("/") && !value.startsWith("//")) return value
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:" ? value : null
  } catch {
    return null
  }
}

type MarqueeProps = HTMLAttributes<HTMLMarqueeElement> & {
  behavior: string
  direction: string
  scrollamount: number
}

function NoticeText({ text }: { text: string }) {
  const [reducedMotion, setReducedMotion] = useState(false)

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReducedMotion(query.matches)
    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])

  if (reducedMotion) {
    return <span className="announcement-track block w-full">{text}</span>
  }

  // Repeat the message until the line is several banner widths long, so the
  // text keeps coming across the width instead of passing one copy at a time.
  // The gap estimate matches the px-6 padding on each copy.
  const copies = Math.max(2, Math.ceil(3000 / (text.length * 7 + 48)))
  const line = Array.from({ length: copies }, (_, index) => (
    <span key={index} className="px-6" aria-hidden={index > 0 || undefined}>
      {text}
    </span>
  ))

  return createElement<MarqueeProps, HTMLMarqueeElement>(
    "marquee",
    {
      className: "announcement-track block w-full whitespace-nowrap",
      behavior: "scroll",
      direction: "left",
      scrollamount: 4,
    },
    line
  )
}

export function AnnouncementBanner({
  banner,
}: {
  banner: { message: string; link: string | null } | null
}) {
  if (!banner) {
    return null
  }

  const href = banner.link ? safeHref(banner.link) : null

  return (
    <div className="border-b bg-primary text-primary-foreground">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-4 py-1.5 text-xs sm:px-6">
        <span className="hidden shrink-0 rounded-sm bg-primary-foreground/15 px-1.5 py-0.5 text-3xs font-semibold tracking-wider uppercase sm:inline">
          Notice
        </span>
        <div className="min-w-0 flex-1 overflow-hidden">
          <NoticeText text={banner.message} />
        </div>
        {href ? (
          <a
            href={href}
            className="shrink-0 font-medium underline underline-offset-2 hover:opacity-80"
            rel="noreferrer noopener"
            target="_blank"
          >
            Details
          </a>
        ) : null}
      </div>
    </div>
  )
}
