import {
  BellIcon,
  BookmarkIcon,
  BookOpenIcon,
  Building2Icon,
  CheckIcon,
  Code2Icon,
  CompassIcon,
  LayoutDashboardIcon,
  MenuIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  UploadIcon,
  UserIcon,
  UserPlusIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react"
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { Link, useLocation, useNavigate } from "react-router"
import { toast } from "sonner"

import { ButtonLink } from "@/components/common/button-link"
import { ThemeToggle } from "@/components/common/theme-toggle"
import { UserAvatar } from "@/components/common/user-avatar"
import { AccountMenu } from "@/components/layout/account-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import { useSearchShortcut } from "@/hooks/use-search-shortcut"
import {
  getPageNavigation,
  type PageNavigation,
  type PageNavigationKind,
} from "@/lib/page-navigation"
import { product } from "@/lib/product"
import { th } from "@/lib/registry"
import { cn } from "@/lib/utils"

interface SidebarItem {
  to: string
  label: string
  icon: LucideIcon
}

const DISCOVER_ITEMS: SidebarItem[] = [
  { to: "/explore", label: "Browse", icon: CompassIcon },
  { to: "/organizations", label: "Organizations", icon: Building2Icon },
  { to: "/authors", label: "Authors", icon: UsersIcon },
  { to: "/saved", label: "Saved", icon: BookmarkIcon },
  { to: "/developers", label: "For developers", icon: BookOpenIcon },
  { to: "/embeds", label: "Embeds", icon: Code2Icon },
]

const LINK_BASE =
  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring [&_svg]:size-4 [&_svg]:shrink-0"

function navLinkClass(active: boolean) {
  return cn(
    LINK_BASE,
    active
      ? "bg-sidebar-accent font-medium text-sidebar-foreground"
      : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
  )
}

function subLinkClass(active: boolean) {
  return cn(
    "block rounded-md px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring",
    active
      ? "bg-sidebar-accent font-medium text-sidebar-foreground"
      : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
  )
}

function isPathActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`)
}

function tabHref(base: string, tab: string) {
  return `${base}?tab=${encodeURIComponent(tab)}`
}

function contextIcon(kind: PageNavigationKind) {
  if (kind === "author") {
    return UserIcon
  }
  if (kind === "extension-manage" || kind === "organization-manage") {
    return SettingsIcon
  }
  return null
}

function BrandLink({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      to="/"
      onClick={onNavigate}
      className="flex shrink-0 items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring"
    >
      <img
        src="/assets/icon-light.svg"
        alt=""
        aria-hidden="true"
        className="h-7 w-auto dark:hidden"
      />
      <img
        src="/assets/icon-dark.svg"
        alt=""
        aria-hidden="true"
        className="hidden h-7 w-auto dark:block"
      />
      <span className="text-sm font-semibold tracking-tight">
        {product.name}
      </span>
    </Link>
  )
}

function SidebarSection({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div>
      <p className="mb-1 px-2 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  )
}

function SidebarSubNav({
  nav,
  onNavigate,
}: {
  nav: PageNavigation
  onNavigate?: () => void
}) {
  return (
    <ul className="mt-0.5 ml-4 flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
      {nav.tabs.map((tab) => {
        const active = tab.value === nav.active
        return (
          <li key={tab.value}>
            <Link
              to={tabHref(nav.parent.to, tab.value)}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={subLinkClass(active)}
            >
              {tab.label}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function SidebarSearch({
  query,
  onQueryChange,
  onSubmit,
  inputRef,
}: {
  query: string
  onQueryChange: (value: string) => void
  onSubmit: (event: FormEvent) => void
  inputRef?: RefObject<HTMLInputElement | null>
}) {
  return (
    <form onSubmit={onSubmit} className="group relative" role="search">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="Search extensions"
        aria-label="Search extensions"
        className="h-9 pr-9 pl-8"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border bg-muted px-1 font-mono text-3xs text-muted-foreground group-focus-within:opacity-0"
      >
        /
      </kbd>
    </form>
  )
}

function SidebarContent({
  mobile = false,
  onNavigate,
  unread,
  query,
  onQueryChange,
  onSubmitSearch,
  searchInputRef,
}: {
  mobile?: boolean
  onNavigate?: () => void
  unread: number
  query: string
  onQueryChange: (value: string) => void
  onSubmitSearch: (event: FormEvent) => void
  searchInputRef?: RefObject<HTMLInputElement | null>
}) {
  const { pathname, search } = useLocation()
  const { user, isAdmin, accounts, signOut, switchAccount } = useAuth()
  const pageNav = getPageNavigation(
    pathname,
    new URLSearchParams(search).get("tab")
  )
  const accountItems: SidebarItem[] = user
    ? [
        { to: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
        { to: "/publish", label: "Publish", icon: UploadIcon },
        { to: "/notifications", label: "Notifications", icon: BellIcon },
        { to: "/settings", label: "Settings", icon: SettingsIcon },
        ...(isAdmin
          ? [{ to: "/admin", label: "Admin", icon: ShieldIcon }]
          : []),
      ]
    : []
  const primaryPaths = new Set(
    [...DISCOVER_ITEMS, ...accountItems].map((item) => item.to)
  )
  const contextNav =
    pageNav && !primaryPaths.has(pageNav.parent.to) ? pageNav : null
  const ContextIcon = contextNav ? contextIcon(contextNav.kind) : null
  const addAccountHref = `/login?add=1&next=${encodeURIComponent(`${pathname}${search}`)}`

  function renderItem(item: SidebarItem) {
    const Icon = item.icon
    const pathActive = isPathActive(pathname, item.to)
    const hasChildren = pageNav?.parent.to === item.to
    const active = pathActive && !hasChildren
    return (
      <li key={item.to}>
        <Link
          to={item.to}
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn(
            navLinkClass(active),
            hasChildren && "font-medium text-sidebar-foreground"
          )}
        >
          <Icon />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.to === "/notifications" && unread > 0 ? (
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-primary"
            />
          ) : null}
        </Link>
        {hasChildren && pageNav ? (
          <SidebarSubNav nav={pageNav} onNavigate={onNavigate} />
        ) : null}
      </li>
    )
  }

  async function switchTo(namespace: string) {
    onNavigate?.()
    try {
      await switchAccount(namespace)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Switch failed.")
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <BrandLink onNavigate={onNavigate} />
      </div>
      <div className="shrink-0 px-3 pb-3">
        <SidebarSearch
          query={query}
          onQueryChange={onQueryChange}
          onSubmit={onSubmitSearch}
          inputRef={searchInputRef}
        />
      </div>
      <nav
        aria-label="Main"
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-3"
      >
        {contextNav ? (
          <div>
            <Link
              to={contextNav.parent.to}
              onClick={onNavigate}
              className={cn(
                LINK_BASE,
                "font-medium text-sidebar-foreground hover:bg-sidebar-accent/70"
              )}
            >
              {ContextIcon ? <ContextIcon /> : null}
              <span className="min-w-0 flex-1 truncate">
                {contextNav.parent.label}
              </span>
            </Link>
            <SidebarSubNav nav={contextNav} onNavigate={onNavigate} />
          </div>
        ) : null}
        <SidebarSection label="Discover">
          {DISCOVER_ITEMS.map(renderItem)}
        </SidebarSection>
        {user ? (
          <SidebarSection label="Account">
            {accountItems.map(renderItem)}
          </SidebarSection>
        ) : null}
      </nav>
      <div className="max-h-[60svh] shrink-0 overflow-y-auto border-t border-sidebar-border p-3">
        {user ? (
          mobile ? (
            <div className="flex flex-col gap-2">
              {accounts.length > 1 ? (
                <div className="flex flex-col gap-1 rounded-lg border p-2">
                  <p className="px-1 text-xs font-medium">Switch accounts</p>
                  {accounts.map((account) => (
                    <button
                      key={account.namespace}
                      type="button"
                      disabled={account.namespace === user.namespace}
                      onClick={() => void switchTo(account.namespace)}
                      className="flex items-center gap-2 rounded-md px-1 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-60 disabled:hover:bg-transparent"
                    >
                      <UserAvatar
                        name={account.displayName}
                        src={account.avatarUrl}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {account.displayName}
                      </span>
                      <span className="font-mono text-2xs text-muted-foreground">
                        @{account.namespace}
                      </span>
                      {account.namespace === user.namespace ? (
                        <CheckIcon className="size-4 text-foreground" />
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : null}
              <ButtonLink
                variant="outline"
                to={addAccountHref}
                onClick={onNavigate}
              >
                <UserPlusIcon /> Add another account
              </ButtonLink>
              <p className="font-mono text-xs text-muted-foreground">
                @{user.namespace}
              </p>
              <ButtonLink
                variant="outline"
                to="/notifications"
                onClick={onNavigate}
              >
                Notifications
              </ButtonLink>
              {isAdmin ? (
                <ButtonLink variant="outline" to="/admin" onClick={onNavigate}>
                  Admin
                </ButtonLink>
              ) : null}
              <Button
                variant="ghost"
                onClick={() => {
                  onNavigate?.()
                  void signOut()
                }}
              >
                {accounts.length > 1
                  ? `Sign out of @${user.namespace}`
                  : "Sign out"}
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">
                  {user.displayName}
                </span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  @{user.namespace}
                </span>
              </div>
              <ThemeToggle />
              <AccountMenu />
            </div>
          )
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <ButtonLink
                variant="outline"
                size="sm"
                className="flex-1"
                to="/login"
                onClick={onNavigate}
              >
                Sign in
              </ButtonLink>
              <ButtonLink
                size="sm"
                className="flex-1"
                to="/signup"
                onClick={onNavigate}
              >
                Create account
              </ButtonLink>
            </div>
            {mobile ? null : (
              <div className="flex justify-end">
                <ThemeToggle />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function AppSidebar() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [query, setQuery] = useState("")
  const [mobileOpen, setMobileOpen] = useState(false)
  const desktopSearch = useRef<HTMLInputElement | null>(null)
  const mobileSearch = useRef<HTMLInputElement | null>(null)
  const focusMobileSearch = useRef(false)

  function openSearch() {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      desktopSearch.current?.focus()
      desktopSearch.current?.select()
      return
    }

    focusMobileSearch.current = true
    setMobileOpen(true)
  }

  useSearchShortcut(openSearch)

  // The sheet mounts its content on open, so the field only exists after the
  // next paint.
  useEffect(() => {
    if (!mobileOpen || !focusMobileSearch.current) {
      return
    }

    focusMobileSearch.current = false
    const timer = window.setTimeout(() => mobileSearch.current?.focus(), 50)
    return () => window.clearTimeout(timer)
  }, [mobileOpen])

  const inbox = useAsync(
    (signal) =>
      user
        ? th.notifications.list({ unread: true, limit: 1, signal })
        : Promise.resolve(null),
    [user?.namespace]
  )

  const unread = inbox.data?.unreadCount ?? 0

  function submitSearch(event: FormEvent) {
    event.preventDefault()
    const text = query.trim()
    void navigate(text ? `/explore?q=${encodeURIComponent(text)}` : "/explore")
    setMobileOpen(false)
  }

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background px-4 lg:hidden">
        <BrandLink />
        <div className="ml-auto flex items-center gap-0.5">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open search"
            onClick={openSearch}
            className="size-9"
          >
            <SearchIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
            className="size-9"
          >
            <MenuIcon />
          </Button>
        </div>
      </header>
      <aside className="sticky top-0 hidden h-svh w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <SidebarContent
          unread={unread}
          query={query}
          onQueryChange={setQuery}
          onSubmitSearch={submitSearch}
          searchInputRef={desktopSearch}
        />
      </aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 max-w-[85vw] gap-0 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
          </SheetHeader>
          <SidebarContent
            mobile
            onNavigate={() => setMobileOpen(false)}
            unread={unread}
            query={query}
            onQueryChange={setQuery}
            onSubmitSearch={submitSearch}
            searchInputRef={mobileSearch}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}
