import {
  ArrowDownIcon,
  ArrowUpIcon,
  BellIcon,
  BookmarkIcon,
  BookOpenIcon,
  Building2Icon,
  Code2Icon,
  CompassIcon,
  CornerDownLeftIcon,
  LayoutDashboardIcon,
  LockIcon,
  ScaleIcon,
  SettingsIcon,
  ShieldIcon,
  UploadIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router"

import type { ExtensionSummary } from "@/lib/api"

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { ExtensionIcon } from "@/components/extensions/extension-icon"
import { useAuth } from "@/context/auth"
import { extend } from "@/lib/product"
import { th } from "@/lib/registry"

interface PaletteCommand {
  id: string
  label: string
  to: string
  icon: LucideIcon
  keywords: string
  requires?: "user" | "admin"
}

const COMMANDS: PaletteCommand[] = [
  {
    id: "explore",
    label: "Browse extensions",
    to: "/explore",
    icon: CompassIcon,
    keywords: "search find registry explore browse extensions",
  },
  {
    id: "authors",
    label: "Authors",
    to: "/authors",
    icon: UsersIcon,
    keywords: "publishers people accounts",
  },
  {
    id: "organizations",
    label: "Organizations",
    to: "/organizations",
    icon: Building2Icon,
    keywords: "orgs teams",
  },
  {
    id: "saved",
    label: "Saved extensions",
    to: "/saved",
    icon: BookmarkIcon,
    keywords: "bookmarks favourites favorites",
  },
  {
    id: "developers",
    label: "Developer guide",
    to: "/developers",
    icon: BookOpenIcon,
    keywords: `docs cli build publish ${extend.command}`,
  },
  {
    id: "embeds",
    label: "Embeds",
    to: "/embeds",
    icon: Code2Icon,
    keywords: "badge iframe widget snippet",
  },
  {
    id: "dashboard",
    label: "Dashboard",
    to: "/dashboard",
    icon: LayoutDashboardIcon,
    keywords: "overview home account",
    requires: "user",
  },
  {
    id: "notifications",
    label: "Notifications",
    to: "/notifications",
    icon: BellIcon,
    keywords: "inbox alerts",
    requires: "user",
  },
  {
    id: "publish",
    label: "Publish an extension",
    to: "/publish",
    icon: UploadIcon,
    keywords: "upload release new version",
    requires: "user",
  },
  {
    id: "settings",
    label: "Settings",
    to: "/settings",
    icon: SettingsIcon,
    keywords: "account profile security tokens webhooks",
    requires: "user",
  },
  {
    id: "admin",
    label: "Admin",
    to: "/admin",
    icon: ShieldIcon,
    keywords: "review queue reports audit instance",
    requires: "admin",
  },
  {
    id: "terms",
    label: "Terms of service",
    to: "/terms",
    icon: ScaleIcon,
    keywords: "legal tos",
  },
  {
    id: "privacy",
    label: "Privacy policy",
    to: "/privacy",
    icon: LockIcon,
    keywords: "legal data",
  },
]

const SEARCH_DELAY = 250

// Ctrl/Cmd+K opens a single box for jumping to a page or an extension, so the
// header search can stay a plain search field.
export function CommandPalette() {
  const navigate = useNavigate()
  const { user, isAdmin } = useAuth()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [found, setFound] = useState<{
    query: string
    items: ExtensionSummary[]
  }>({ query: "", items: [] })

  const query = text.trim()
  const commands = useMemo(
    () =>
      COMMANDS.filter((command) => {
        if (command.requires === "user" && !user) {
          return false
        }
        if (command.requires === "admin" && !isAdmin) {
          return false
        }
        return true
      }),
    [user, isAdmin]
  )
  const extensions = useMemo(
    () => (found.query === query ? found.items : []),
    [found, query]
  )

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "k"
      ) {
        return
      }
      event.preventDefault()
      setText("")
      setFound({ query: "", items: [] })
      setOpen(true)
    }

    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  useEffect(() => {
    if (!open || !query) {
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      th.extensions
        .search(query, { limit: 5, signal: controller.signal })
        .then((page) => setFound({ query, items: page.data }))
        .catch(() => {
          // A failed lookup just leaves the page commands alone.
        })
    }, SEARCH_DELAY)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  function changeOpen(next: boolean) {
    setOpen(next)
    if (!next) {
      setText("")
      setFound({ query: "", items: [] })
    }
  }

  function choose(to: string) {
    changeOpen(false)
    void navigate(to)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={changeOpen}
      title="Search and jump"
      description="Search pages and extensions"
      className="sm:max-w-lg"
    >
      <Command
        loop
        label="Search pages and extensions"
        className="rounded-xl! bg-transparent p-0"
      >
        <CommandInput
          value={text}
          onValueChange={setText}
          aria-label="Search pages and extensions"
          placeholder="Search pages and extensions…"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="h-11! text-sm!"
        />
        <CommandList className="max-h-80 p-1">
          <CommandEmpty>
            {query ? `Nothing matches “${query}”.` : "Type to search."}
          </CommandEmpty>
          {commands.length > 0 ? (
            <CommandGroup heading="Pages">
              {commands.map((command) => {
                const Icon = command.icon
                return (
                  <CommandItem
                    key={command.id}
                    value={command.label}
                    keywords={command.keywords.split(" ")}
                    onSelect={() => choose(command.to)}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">
                      {command.label}
                    </span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          ) : null}
          {extensions.length > 0 ? (
            <CommandGroup heading="Extensions">
              {extensions.map((extension) => (
                <CommandItem
                  key={`${extension.namespace}/${extension.id}`}
                  value={`${extension.name} @${extension.namespace}/${extension.id}`}
                  onSelect={() =>
                    choose(`/@${extension.namespace}/${extension.id}`)
                  }
                >
                  <ExtensionIcon
                    name={extension.name}
                    color1={extension.color1}
                    size="xs"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {extension.name}
                  </span>
                  <span className="max-w-[55%] min-w-0 truncate font-mono text-2xs text-muted-foreground">
                    @{extension.namespace}/{extension.id}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-2xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <ArrowUpIcon className="size-3" />
            <ArrowDownIcon className="size-3" />
            move
          </span>
          <span className="flex items-center gap-1">
            <CornerDownLeftIcon className="size-3" />
            open
          </span>
          <span className="ml-auto">Ctrl K</span>
        </div>
      </Command>
    </CommandDialog>
  )
}
