import type { ProductManifest } from "@triflarejs/libproduct"

export interface ExtendData {
  name?: string
  package?: string
  command?: string
  configFilename?: string
}

export interface ProductExtra {
  extend?: ExtendData
  defaults?: {
    apiUrl?: string
  }
  branding?: {
    colors?: {
      primary?: string
      secondary?: string
      tertiary?: string
    }
  }
}

export type UiProduct = ProductManifest & { extra: ProductExtra }

// Replaced at build time with the libproduct manifest from product.yaml; see
// vite.config.ts. Components can read it directly instead of threading it
// through a loader.
declare const __PRODUCT__: UiProduct

export const product: UiProduct = __PRODUCT__

export function productName(): string {
  return product.name
}

const FALLBACK_EXTEND = {
  name: "Triflare Extend",
  package: "@triflarejs/extend",
  command: "extend",
  configFilename: "extend.yaml",
}

const extendSection = product.extra?.extend

// The compiler and CLI the copy points at. Every mention of the tool, its
// package, and its command comes from here.
export const extend = {
  name: extendSection?.name ?? FALLBACK_EXTEND.name,
  package: extendSection?.package ?? FALLBACK_EXTEND.package,
  command: extendSection?.command ?? FALLBACK_EXTEND.command,
  configFilename:
    extendSection?.configFilename ?? FALLBACK_EXTEND.configFilename,
}

// The instance a build falls back to when config.yaml names no API URL.
export const officialApiUrl =
  product.extra?.defaults?.apiUrl ?? "https://marketplace.sdisk.us/api/v1"

const FALLBACK_COLORS = {
  primary: "#FFEA35",
  secondary: "#F1C40F",
  tertiary: "#CB9E00",
}

export function brandingColors() {
  const colors = product.extra?.branding?.colors ?? {}
  return {
    primary: colors.primary ?? product.theme?.accent ?? FALLBACK_COLORS.primary,
    secondary:
      colors.secondary ??
      product.theme?.accentSecondary ??
      FALLBACK_COLORS.secondary,
    tertiary: colors.tertiary ?? FALLBACK_COLORS.tertiary,
  }
}
