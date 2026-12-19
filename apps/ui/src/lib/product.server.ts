import type { ProductManifest } from "@triflarejs/libproduct"
import { loadOwnProductManifest } from "@triflarejs/libproduct/node"

// Read from the app's own product.yaml. Only the build calls this: the values
// land in the bundles through `define`, so a deploy never has to ship the YAML.
export async function loadProduct(): Promise<ProductManifest> {
  const { manifest } = await loadOwnProductManifest(import.meta.url)
  return manifest
}
