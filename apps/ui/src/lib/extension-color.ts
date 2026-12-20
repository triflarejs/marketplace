import type { CSSProperties } from "react"

import { brandingColors } from "@/lib/product"

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

function channelLuminance(hex: string, offset: number): number {
  const value = parseInt(hex.slice(offset, offset + 2), 16) / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(hex: string): number {
  return (
    0.2126 * channelLuminance(hex, 1) +
    0.7152 * channelLuminance(hex, 3) +
    0.0722 * channelLuminance(hex, 5)
  )
}

function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a)
  const second = relativeLuminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

/**
 * The extension's color1 from getInfo(), or the instance's brand primary when
 * a release does not declare one. Extend always emits a color1 in getInfo(), so
 * the fallback only covers older rows and hand-made manifests.
 */
export function extensionColor(color1?: string | null): {
  accent: string
  foreground: string
} {
  const accent =
    typeof color1 === "string" && HEX_COLOR.test(color1)
      ? color1
      : brandingColors().primary
  const light = "#ffffff"
  const dark = "#111827"
  return {
    accent,
    foreground:
      contrastRatio(accent, light) >= contrastRatio(accent, dark)
        ? light
        : dark,
  }
}

/**
 * Scopes the page's primary/ring tokens to the extension's color1 and exposes
 * the tinted surfaces used by the extension header. Set on an ancestor so the
 * scoped tokens stay inside that page.
 */
export function extensionThemeVars(color1?: string | null): CSSProperties {
  const { accent, foreground } = extensionColor(color1)
  return {
    "--extension-color": accent,
    "--primary": accent,
    "--primary-foreground": foreground,
    "--ring": accent,
    "--extension-soft": `color-mix(in srgb, ${accent} 10%, var(--background))`,
    "--extension-border": `color-mix(in srgb, ${accent} 32%, var(--border))`,
  } as CSSProperties
}
