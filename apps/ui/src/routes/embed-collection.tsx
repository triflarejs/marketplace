import { useLoaderData } from "react-router"

import {
  CollectionEmbedCard,
  EmbedFrame,
  MissingEmbedCard,
} from "@/components/embeds/embed-cards"
import { serverApi } from "@/lib/api.server"
import { embedSize, embedTheme } from "@/lib/embeds"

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
  const url = new URL(request.url)
  const theme = embedTheme(url.searchParams.get("theme"))
  const size = embedSize(url.searchParams.get("size"))
  const origin = url.origin

  if (!namespace || !slug) {
    return { collection: null, theme, size, origin }
  }

  try {
    const collection = await serverApi().collections.get(namespace, slug)
    return { collection, theme, size, origin }
  } catch {
    return { collection: null, theme, size, origin }
  }
}

export default function EmbedCollectionRoute() {
  const { collection, theme, size, origin } = useLoaderData<typeof loader>()

  return (
    <EmbedFrame theme={theme}>
      {collection ? (
        <CollectionEmbedCard
          collection={collection}
          origin={origin}
          size={size}
        />
      ) : (
        <MissingEmbedCard what="collection" />
      )}
    </EmbedFrame>
  )
}
