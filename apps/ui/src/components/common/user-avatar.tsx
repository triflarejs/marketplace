import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { initials } from "@/lib/format"
import { assetUrl } from "@/lib/registry"

export function UserAvatar({
  name,
  src,
  size = "default",
  className,
}: {
  name: string
  src?: string | null
  size?: "sm" | "default" | "lg" | "xl"
  className?: string
}) {
  const resolved = assetUrl(src)
  const textSize =
    size === "xl"
      ? "text-2xl"
      : size === "lg"
        ? "text-xl"
        : size === "sm"
          ? "text-3xs"
          : undefined

  return (
    <Avatar size={size} className={className}>
      {resolved ? <AvatarImage src={resolved} alt="" /> : null}
      <AvatarFallback className={textSize}>
        {initials(name) || "?"}
      </AvatarFallback>
    </Avatar>
  )
}
