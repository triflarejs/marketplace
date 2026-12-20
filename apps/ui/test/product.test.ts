import { expect, test } from "rstack/test"

import { loadProduct } from "../src/lib/product.server.ts"

test("the UI product manifest loads through libproduct", async () => {
  const manifest = await loadProduct()
  expect(manifest.name).toBe("Triflare Marketplace")
  expect(manifest.version).toBeTruthy()
  expect(manifest.tagline).toBeTruthy()
  expect(manifest.theme.accent.toLowerCase()).toBe("#ffea35")
  expect(manifest.theme.accentSecondary.toLowerCase()).toBe("#f1c40f")
  expect(manifest.extra.defaults.apiUrl).toBe(
    "https://marketplace.sdisk.us/api/v1"
  )
  expect(manifest.extra.extend.package).toBe("@triflarejs/extend")
  expect(manifest.extra.branding.colors.tertiary.toLowerCase()).toBe("#cb9e00")
})
