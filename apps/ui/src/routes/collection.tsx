import { serverApi } from "@/lib/api.server"
import { collectionKey } from "@/lib/preload"
import { readSession } from "@/lib/session.server"

export { CollectionPage as default } from "@/pages/collection-page"

export async function loader({
  request,
  params,
}: {
  request: Request
  params: Record<string, string | undefined>
}) {
  const handle = params.namespace ?? ""
  const namespace = handle.startsWith("@") ? handle.slice(1) : handle
  const slug = params.slug ?? ""
  if (!namespace || !slug) {
    return { preload: {} }
  }
  const session = await readSession(request)
  const api = serverApi(session.get("token"))
  try {
    const collection = await api.collections.get(namespace, slug)
    return { preload: { [collectionKey(namespace, slug)]: collection } }
  } catch {
    return { preload: {} }
  }
}
