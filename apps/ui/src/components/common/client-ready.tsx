import { useEffect, type ReactNode } from "react"

/**
 * Marks the document as hydrated once the content below it has mounted.
 * Browser tests wait on the attribute to know the screen's handlers are
 * attached, so it has to sit above every surface that replaces the routed page.
 */
export function ClientReady({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.dataset.clientReady = "true"
  }, [])

  return <>{children}</>
}
