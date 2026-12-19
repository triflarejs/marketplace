import { useEffect, useRef } from "react"
import { toast } from "sonner"

import { useAuth } from "@/context/auth"
import { th } from "@/lib/registry"
import { clearSaved, useSaved } from "@/lib/saved"

// Uploads the browser's local saved list to the account's `saved` collection
// once, on the first signed-in visit, then clears the local copy.
export function CollectionSync() {
  const { user } = useAuth()
  const local = useSaved()
  const attempted = useRef<string | null>(null)

  useEffect(() => {
    if (!user || local.length === 0) {
      return
    }
    const key = `${user.namespace}:${local.length}`
    if (attempted.current === key) {
      return
    }
    attempted.current = key
    const entries = local.map((entry) => `@${entry.namespace}/${entry.id}`)
    let cancelled = false
    th.collections
      .addSaved(entries)
      .then(() => {
        if (!cancelled) {
          clearSaved()
        }
      })
      .catch(() => {
        if (!cancelled) {
          attempted.current = null
          toast.error("We couldn’t move your saved list to your account yet.")
        }
      })
    return () => {
      cancelled = true
    }
  }, [user, local])

  return null
}
