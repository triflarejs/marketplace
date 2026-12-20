import { serverApi } from "@/lib/api.server"
import { exploreKey } from "@/lib/preload"

export { ExplorePage as default } from "@/pages/explore-page"

const SORTS = ["recent", "downloads", "updated", "name", "rating"] as const

type Sort = (typeof SORTS)[number]

function isSort(value: string): value is Sort {
  return SORTS.some((sort) => sort === value)
}

export async function loader({ request }: { request: Request }) {
  const url = new URL(request.url)
  const query = url.searchParams.get("q") ?? ""
  const requested = url.searchParams.get("sort") ?? ""
  const sort: Sort = isSort(requested) ? requested : "recent"
  const license = url.searchParams.get("license") ?? ""
  const category = url.searchParams.get("category") ?? ""
  const tag = url.searchParams.get("tag") ?? ""
  const target = url.searchParams.get("target") ?? ""

  const options = {
    sort,
    license: license || undefined,
    category: category || undefined,
    tag: tag || undefined,
    target: target || undefined,
    limit: 20,
  }

  try {
    const api = serverApi()
    const page = query
      ? await api.extensions.search(query, options)
      : await api.extensions.list(options)
    return {
      preload: {
        [exploreKey(query, sort, license, category, tag, target)]: page,
      },
    }
  } catch {
    return { preload: {} }
  }
}
