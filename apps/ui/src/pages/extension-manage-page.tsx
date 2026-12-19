import { ExternalLinkIcon, ShieldAlertIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState, ErrorState } from "@/components/common/async-state"
import { ButtonLink } from "@/components/common/button-link"
import { NotFoundPage } from "@/pages/not-found-page"
import { PageHeader } from "@/components/common/page-header"
import { ExtensionIcon } from "@/components/extensions/extension-icon"
import { AnalyticsTab } from "@/components/manage/analytics-tab"
import { OwnersTab } from "@/components/manage/owners-tab"
import { TagsTab } from "@/components/manage/tags-tab"
import { TransfersTab } from "@/components/manage/transfers-tab"
import { VersionsTab } from "@/components/manage/versions-tab"
import { WebhookManager } from "@/components/settings/webhook-manager"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import { resolveManageAccess } from "@/lib/extension-access"
import { extensionThemeVars } from "@/lib/extension-color"
import { formatDate } from "@/lib/format"
import {
  MANAGE_TABS,
  MANAGE_TAB_ALIASES,
  resolvePageTab,
} from "@/lib/page-navigation"
import { manageKeys } from "@/lib/preload"
import { errorMessage, th } from "@/lib/registry"

export function ExtensionManagePage() {
  const { namespace: handle = "", id = "" } = useParams()
  const namespace = handle.startsWith("@") ? handle.slice(1) : ""

  if (!namespace) {
    return <NotFoundPage />
  }

  return (
    <ExtensionManage key={`${namespace}/${id}`} namespace={namespace} id={id} />
  )
}

function ExtensionManage({ namespace, id }: { namespace: string; id: string }) {
  const { user, isAdmin } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const tab = resolvePageTab(
    MANAGE_TABS,
    params.get("tab"),
    MANAGE_TAB_ALIASES,
    "releases"
  )
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const access = useAsync(
    async (signal) => {
      if (!user) {
        throw new Error("Sign in to manage this extension.")
      }
      // A project whose first release is still waiting has no published detail,
      // so the resolver reaches it through the releases only an owner can read.
      return resolveManageAccess(th, namespace, id, user, isAdmin, signal)
    },
    [namespace, id, user?.namespace, isAdmin],
    manageKeys.access(namespace, id, user?.namespace, isAdmin)
  )

  if (access.status === "error") {
    return (
      <ErrorState
        message={access.error ?? "We couldn’t load this extension."}
        onRetry={access.reload}
      />
    )
  }

  if (access.status === "loading" || !access.data) {
    return (
      <PageHeader title="Manage extension" description="Checking access…" />
    )
  }

  const { extension, allowed } = access.data

  if (!allowed) {
    return (
      <EmptyState
        title="You do not manage this extension"
        description="Only an owner of this extension, an owner of its organization, or a registry administrator can change it."
        action={
          <ButtonLink
            variant="outline"
            to={`/@${extension.namespace}/${extension.id}`}
          >
            Back to the extension
          </ButtonLink>
        }
      />
    )
  }

  async function deleteExtension() {
    setDeleting(true)
    try {
      await th.extensions.delete(extension.namespace, extension.id)
      toast.success("Extension deleted.")
      void navigate(`/@${extension.namespace}`)
    } catch (error) {
      toast.error(errorMessage(error))
      setDeleting(false)
    }
  }

  return (
    <div
      className="flex flex-col gap-6"
      style={extensionThemeVars(extension.color1)}
    >
      <PageHeader
        eyebrow={`@${extension.namespace}/${extension.id}`}
        title={extension.name}
        leading={
          <ExtensionIcon
            name={extension.name}
            color1={extension.color1}
            size="lg"
          />
        }
        description="Manage releases, access, delivery notifications, and this extension’s settings."
        actions={
          <ButtonLink
            variant="outline"
            to={`/@${extension.namespace}/${extension.id}`}
          >
            <ExternalLinkIcon /> View public page
          </ButtonLink>
        }
      />

      {extension.hold ? (
        <Alert variant="destructive">
          <ShieldAlertIcon />
          <AlertTitle>This extension is on hold</AlertTitle>
          <AlertDescription>
            {extension.hold.reason}{" "}
            {extension.hold.until
              ? `The hold ends ${formatDate(extension.hold.until)}. `
              : ""}
            Publishing, transfers, and owner changes are blocked until an
            administrator lifts the hold.
          </AlertDescription>
        </Alert>
      ) : null}

      {tab === "releases" ? (
        <VersionsTab extension={extension} onChanged={access.reload} />
      ) : null}
      {tab === "analytics" ? <AnalyticsTab extension={extension} /> : null}
      {tab === "labels" ? <TagsTab extension={extension} /> : null}
      {tab === "access" ? (
        <div className="flex w-full flex-col gap-10">
          <OwnersTab extension={extension} />
          <TransfersTab extension={extension} />
        </div>
      ) : null}
      {tab === "automation" ? (
        <div className="flex w-full flex-col">
          <WebhookManager
            title="Delivery notifications"
            preloadKey={manageKeys.webhooks(extension.namespace, extension.id)}
            actions={{
              list: () =>
                th.extensions.webhooks.list(extension.namespace, extension.id),
              create: (payload) =>
                th.extensions.webhooks.create(
                  extension.namespace,
                  extension.id,
                  payload
                ),
              remove: (webhookId) =>
                th.extensions.webhooks.delete(
                  extension.namespace,
                  extension.id,
                  webhookId
                ),
              listDeliveries: (webhookId) =>
                th.extensions.webhooks.listDeliveries(
                  extension.namespace,
                  extension.id,
                  webhookId,
                  {
                    limit: 10,
                  }
                ),
              redeliver: (webhookId, deliveryId) =>
                th.extensions.webhooks.redeliver(
                  extension.namespace,
                  extension.id,
                  webhookId,
                  deliveryId
                ),
            }}
          />
        </div>
      ) : null}
      {tab === "settings" ? (
        <div className="w-full">
          <div className="flex flex-col gap-2 rounded-lg border border-destructive/30 p-4">
            <h2 className="text-base font-medium text-destructive">
              Delete this extension
            </h2>
            <p className="text-sm text-muted-foreground">
              Removes @{extension.namespace}/{extension.id} and every release,
              label, transfer, and delivery destination attached to it. This
              cannot be undone.
            </p>
            <Button
              variant="destructive"
              className="self-start"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2Icon /> Delete extension
            </Button>
          </div>
          <ConfirmDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            title={`Delete ${extension.name}?`}
            description="Every version and build is deleted with it. There is no undo."
            confirmLabel="Delete permanently"
            confirmPhrase={`@${extension.namespace}/${extension.id}`}
            destructive
            pending={deleting}
            onConfirm={() => void deleteExtension()}
          />
        </div>
      ) : null}
    </div>
  )
}
