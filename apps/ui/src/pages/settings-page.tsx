import { useSearchParams } from "react-router"

import { PageHeader } from "@/components/common/page-header"
import { OrganizationsTab } from "@/components/settings/organizations-tab"
import { ProfileForm } from "@/components/settings/profile-form"
import { ReportsTab } from "@/components/settings/reports-tab"
import { SecurityTab } from "@/components/settings/security-tab"
import { TokensTab } from "@/components/settings/tokens-tab"
import { WebhookManager } from "@/components/settings/webhook-manager"
import { useAuth } from "@/context/auth"
import { SETTINGS_TABS, resolvePageTab } from "@/lib/page-navigation"
import { settingsKeys } from "@/lib/preload"
import { th } from "@/lib/registry"

export function SettingsPage() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const tab = resolvePageTab(SETTINGS_TABS, params.get("tab"), {}, "profile")

  if (!user) {
    return null
  }

  const namespace = user.namespace

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description={`Manage your public profile, account security, automation, and organizations for @${user.namespace}.`}
      />

      {tab === "profile" ? <ProfileForm /> : null}
      {tab === "security" ? <SecurityTab /> : null}
      {tab === "tokens" ? <TokensTab /> : null}
      {tab === "webhooks" ? (
        <div className="flex w-full flex-col">
          <WebhookManager
            title="Delivery notifications"
            preloadKey={settingsKeys.webhooks}
            actions={{
              list: () => th.users.webhooks.list(namespace),
              create: (payload) => th.users.webhooks.create(namespace, payload),
              remove: (id) => th.users.webhooks.delete(namespace, id),
              listDeliveries: (id) =>
                th.users.webhooks.listDeliveries(namespace, id, { limit: 10 }),
              redeliver: (id, deliveryId) =>
                th.users.webhooks.redeliver(namespace, id, deliveryId),
            }}
          />
        </div>
      ) : null}
      {tab === "reports" ? <ReportsTab /> : null}
      {tab === "organizations" ? <OrganizationsTab /> : null}
    </div>
  )
}
