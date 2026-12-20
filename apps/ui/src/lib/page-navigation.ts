export interface PageTab {
  value: string
  label: string
}

export const ADMIN_TABS = [
  { value: "users", label: "Users" },
  { value: "review", label: "Review queue" },
  { value: "reviews", label: "Reviews" },
  { value: "reports", label: "Reports" },
  { value: "moderation", label: "Moderation" },
  { value: "audit", label: "Audit log" },
  { value: "drivers", label: "Drivers" },
  { value: "outbox", label: "Outbox" },
  { value: "instance", label: "Registry" },
  { value: "legal", label: "Legal" },
] as const satisfies readonly PageTab[]
export type AdminTab = (typeof ADMIN_TABS)[number]["value"]

export const SETTINGS_TABS = [
  { value: "profile", label: "Profile" },
  { value: "security", label: "Security" },
  { value: "tokens", label: "Automation" },
  { value: "webhooks", label: "Delivery" },
  { value: "reports", label: "Reports" },
  { value: "organizations", label: "Organizations" },
] as const satisfies readonly PageTab[]
export type SettingsTab = (typeof SETTINGS_TABS)[number]["value"]

export const MANAGE_TABS = [
  { value: "releases", label: "Releases" },
  { value: "analytics", label: "Analytics" },
  { value: "labels", label: "Version labels" },
  { value: "access", label: "Access" },
  { value: "automation", label: "Automation" },
  { value: "settings", label: "Settings" },
] as const satisfies readonly PageTab[]
export type ManageTab = (typeof MANAGE_TABS)[number]["value"]

// Older links, notifications, and bookmarks used other names for the same
// panels; keep them working now that the tab lives in the URL.
export const MANAGE_TAB_ALIASES: Readonly<Record<string, ManageTab>> = {
  versions: "releases",
  tags: "labels",
  owners: "access",
  people: "access",
  webhooks: "automation",
  delivery: "automation",
  danger: "settings",
}

export const ORG_MANAGE_TABS = [
  { value: "profile", label: "Profile" },
  { value: "owners", label: "Owners" },
  { value: "webhooks", label: "Delivery" },
  { value: "settings", label: "Settings" },
] as const satisfies readonly PageTab[]
export type OrgManageTab = (typeof ORG_MANAGE_TABS)[number]["value"]

export const ORG_MANAGE_TAB_ALIASES: Readonly<Record<string, OrgManageTab>> = {
  access: "owners",
  people: "owners",
  delivery: "webhooks",
  automation: "webhooks",
  danger: "settings",
}

export const AUTHOR_TABS = [
  { value: "extensions", label: "Extensions" },
  { value: "collections", label: "Collections" },
] as const satisfies readonly PageTab[]
export type AuthorTab = (typeof AUTHOR_TABS)[number]["value"]

export const NOTIFICATION_TABS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
] as const satisfies readonly PageTab[]
export type NotificationTab = (typeof NOTIFICATION_TABS)[number]["value"]

export type PageNavigationKind =
  | "admin"
  | "settings"
  | "notifications"
  | "extension-manage"
  | "organization-manage"
  | "author"

export interface PageNavigation {
  kind: PageNavigationKind
  parent: { to: string; label: string }
  tabs: readonly PageTab[]
  active: string
}

export function resolvePageTab<T extends string>(
  tabs: readonly { value: T }[],
  requested: string | null,
  aliases: Readonly<Record<string, T>>,
  fallback: T
): T {
  if (requested && tabs.some((tab) => tab.value === requested)) {
    return requested as T
  }
  if (requested) {
    const alias = aliases[requested]
    if (alias) {
      return alias
    }
  }
  return fallback
}

export function getPageNavigation(
  pathname: string,
  requestedTab: string | null
): PageNavigation | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname

  if (path === "/admin") {
    return {
      kind: "admin",
      parent: { to: "/admin", label: "Admin" },
      tabs: ADMIN_TABS,
      active: resolvePageTab(ADMIN_TABS, requestedTab, {}, "review"),
    }
  }

  if (path === "/settings") {
    return {
      kind: "settings",
      parent: { to: "/settings", label: "Settings" },
      tabs: SETTINGS_TABS,
      active: resolvePageTab(SETTINGS_TABS, requestedTab, {}, "profile"),
    }
  }

  if (path === "/notifications") {
    return {
      kind: "notifications",
      parent: { to: "/notifications", label: "Notifications" },
      tabs: NOTIFICATION_TABS,
      active: resolvePageTab(NOTIFICATION_TABS, requestedTab, {}, "all"),
    }
  }

  const organizationManage = /^\/organizations\/([^/]+)\/manage$/.exec(path)
  if (organizationManage) {
    const namespace = organizationManage[1]
    return {
      kind: "organization-manage",
      parent: { to: path, label: `@${namespace}` },
      tabs: ORG_MANAGE_TABS,
      active: resolvePageTab(
        ORG_MANAGE_TABS,
        requestedTab,
        ORG_MANAGE_TAB_ALIASES,
        "profile"
      ),
    }
  }

  const extensionManage = /^\/(@[^/]+)\/([^/]+)\/manage$/.exec(path)
  if (extensionManage) {
    const [, owner, id] = extensionManage
    return {
      kind: "extension-manage",
      parent: { to: path, label: `${owner}/${id}` },
      tabs: MANAGE_TABS,
      active: resolvePageTab(
        MANAGE_TABS,
        requestedTab,
        MANAGE_TAB_ALIASES,
        "releases"
      ),
    }
  }

  const author = /^\/(@[^/]+)$/.exec(path)
  if (author) {
    return {
      kind: "author",
      parent: { to: path, label: author[1] },
      tabs: AUTHOR_TABS,
      active: resolvePageTab(AUTHOR_TABS, requestedTab, {}, "extensions"),
    }
  }

  return null
}
