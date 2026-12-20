import { extensionColor } from "@/lib/extension-color"
import { initials } from "@/lib/format"
import { cn } from "@/lib/utils"

const SIZES = {
  xs: "size-5 rounded-sm text-2xs",
  sm: "size-7 rounded-md text-xs",
  md: "size-9 rounded-md text-sm",
  lg: "size-12 rounded-lg text-lg",
  xl: "size-14 rounded-xl text-xl",
} as const

export function ExtensionIcon({
  name,
  color1,
  size = "md",
  className,
}: {
  name: string
  color1?: string | null
  size?: keyof typeof SIZES
  className?: string
}) {
  const { accent, foreground } = extensionColor(color1)
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: accent, color: foreground }}
      className={cn(
        "flex shrink-0 items-center justify-center font-semibold select-none",
        SIZES[size],
        className
      )}
    >
      {initials(name).slice(0, 1) || "?"}
    </span>
  )
}
