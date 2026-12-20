import {
  BadgeCheckIcon,
  BookmarkCheckIcon,
  BookmarkIcon,
  DownloadIcon,
  FolderPlusIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  HourglassIcon,
  MegaphoneIcon,
  SettingsIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
  UserCheckIcon,
  UserPlusIcon,
} from "lucide-react"
import { useState } from "react"
import { Link, useLocation, useParams } from "react-router"
import { toast } from "sonner"

import type { VersionInfo } from "@/lib/api"

import { ErrorState } from "@/components/common/async-state"
import { ButtonLink } from "@/components/common/button-link"
import { NotFoundPage } from "@/pages/not-found-page"
import { CopyButton } from "@/components/common/copy-button"
import { AddToCollectionDialog } from "@/components/collections/add-to-collection-dialog"
import { ReportDialog } from "@/components/common/report-dialog"
import { SourceViewerDialog } from "@/components/sources/source-viewer-dialog"
import { UserAvatar } from "@/components/common/user-avatar"
import { ExtensionIcon } from "@/components/extensions/extension-icon"
import { ReviewsSection } from "@/components/extensions/reviews-section"
import { StarRating } from "@/components/extensions/star-rating"
import { VersionStatusBadge } from "@/components/extensions/version-status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/context/auth"
import { useAsync } from "@/hooks/use-async"
import { usePageMeta } from "@/hooks/use-page-meta"
import { loadExtensionData, type ExtensionData } from "@/lib/extension-data"
import { extensionThemeVars } from "@/lib/extension-color"
import { product } from "@/lib/product"
import { formatDate, formatNumber } from "@/lib/format"
import { licenseName } from "@/lib/licenses"
import { categoryLabel, TARGETS } from "@/lib/marketplace-metadata"
import { extensionKey } from "@/lib/preload"
import {
  apiUrl,
  badgeUrl,
  downloadUrl,
  errorMessage,
  saveBlob,
  th,
} from "@/lib/registry"
import { isSaved, toggleSaved } from "@/lib/saved"

type BadgeField = "all" | "version" | "downloads" | "license"

// The registry can serve a badge for a single fact; the combined badge stays the
// default because it fits on one line in a README.
const BADGE_FIELDS: Array<{ value: BadgeField; label: string }> = [
  { value: "all", label: "Version, downloads and license" },
  { value: "version", label: "Version" },
  { value: "downloads", label: "Downloads" },
  { value: "license", label: "License" },
]

export function ExtensionPage() {
  const { namespace: handle = "", id = "" } = useParams()
  const namespace = handle.startsWith("@") ? handle.slice(1) : ""

  if (!namespace) {
    return <NotFoundPage />
  }

  return (
    <ExtensionView key={`${namespace}/${id}`} namespace={namespace} id={id} />
  )
}

function ExtensionView({ namespace, id }: { namespace: string; id: string }) {
  const { user, isAdmin } = useAuth()
  const location = useLocation()
  const [downloading, setDownloading] = useState<string | null>(null)
  const [followPending, setFollowPending] = useState(false)
  const [advisoryOpen, setAdvisoryOpen] = useState(false)
  const [advisoryMessage, setAdvisoryMessage] = useState("")
  const [advisoryPending, setAdvisoryPending] = useState(false)
  const [installRef, setInstallRef] = useState<string | null>(null)
  const [sourceTarget, setSourceTarget] = useState<VersionInfo | null>(null)
  const [badgeField, setBadgeField] = useState<BadgeField>("all")
  const [holdOpen, setHoldOpen] = useState(false)
  const [holdReason, setHoldReason] = useState("")
  const [holdPending, setHoldPending] = useState(false)
  const [saving, setSaving] = useState(false)
  const [collectionOpen, setCollectionOpen] = useState(false)
  const [savedOverride, setSavedOverride] = useState<boolean | null>(null)

  const result = useAsync<ExtensionData>(
    (signal) => loadExtensionData(th, namespace, id, user?.namespace, signal),
    [namespace, id, user?.namespace],
    extensionKey(namespace, id, user?.namespace)
  )

  usePageMeta(
    result.data?.extension.name,
    result.data?.extension.description || undefined
  )

  if (result.status === "error") {
    return (
      <ErrorState
        message={result.error ?? "We couldn’t load this extension."}
        onRetry={result.reload}
      />
    )
  }

  if (result.status === "loading" || !result.data) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-4 w-52" />
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const { extension, tags, owners, isOrgOwner, unpublished } = result.data
  const primaryOwner = owners[0]
  const latest = extension.versions[0]
  const ownsExtension =
    user?.namespace === extension.namespace ||
    isOrgOwner ||
    owners.some((owner) => owner.namespace === user?.namespace)
  const isOwner = isAdmin || ownsExtension
  const follower = extension.viewer?.following ?? false
  const localSaved = isSaved(extension.namespace, extension.id)
  const saved = user ? (savedOverride ?? result.data.saved) : localSaved
  const distTags = Object.entries(tags)
  const selectedTag = installRef && tags[installRef] ? installRef : null
  const latestInstallUrl =
    latest?._links?.download ??
    latest?.dist?.downloadUrl ??
    downloadUrl(extension.namespace, extension.id, extension.version)
  const installUrl = selectedTag
    ? downloadUrl(extension.namespace, extension.id, tags[selectedTag])
    : latestInstallUrl
  // An empty target list means the author did not restrict editors.
  const declaredTargets = new Set(
    extension.targets && extension.targets.length > 0
      ? extension.targets
      : TARGETS.map((target) => target.value)
  )
  const fxCommand = `fx vendor add marketplace:@${extension.namespace}/${extension.id}${
    selectedTag ? `@${selectedTag}` : ""
  }`
  const channelItems = [
    { value: "latest", label: `Latest (v${extension.version})` },
    ...distTags.map(([tag, version]) => ({
      value: tag,
      label: `${tag} (v${version})`,
    })),
  ]
  const badgePath = `/badge/@${extension.namespace}/${extension.id}`
  // The preview is loaded from this server, which fetches the SVG; the copied
  // address still names the registry, because a README shows the badge on a
  // site this app is not in front of.
  const badgeSrc = badgeUrl(
    extension.namespace,
    extension.id,
    badgeField === "all" ? undefined : badgeField
  )
  const badgeRegistryUrl = apiUrl(
    badgeField === "all" ? badgePath : `${badgePath}/${badgeField}`
  )
  const pageUrl =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}/@${extension.namespace}/${extension.id}`
  const badgeLabel = BADGE_FIELDS.find((field) => field.value === badgeField)
  const badgeMarkdown = `[![${product.name} ${badgeLabel?.label ?? ""}](${badgeRegistryUrl})](${pageUrl})`

  async function handleDownload(version: string) {
    setDownloading(version)
    try {
      const blob = await th.extensions.versions.download(
        extension.namespace,
        extension.id,
        version
      )
      saveBlob(blob, `${extension.id}-${version}.js`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed.")
    } finally {
      setDownloading(null)
    }
  }

  async function handleSave() {
    if (!user) {
      const nowSaved = toggleSaved(extension)
      toast.success(nowSaved ? "Saved to your list." : "Removed from saved.")
      return
    }
    setSaving(true)
    try {
      if (saved) {
        await th.collections.removeItem(
          user.namespace,
          "saved",
          extension.namespace,
          extension.id
        )
        setSavedOverride(false)
        toast.success("Removed from saved.")
      } else {
        await th.collections.addSaved([
          `@${extension.namespace}/${extension.id}`,
        ])
        setSavedOverride(true)
        toast.success("Saved to your account.")
      }
    } catch (error) {
      if (!saved && (error as { status?: number })?.status === 404) {
        setSavedOverride(false)
      }
      toast.error(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function submitHold(event: React.FormEvent) {
    event.preventDefault()
    const reason = holdReason.trim()
    if (!reason) {
      return
    }
    setHoldPending(true)
    try {
      await th.admin.holdExtension(extension.namespace, extension.id, {
        reason,
      })
      toast.success(`@${extension.namespace}/${extension.id} is on hold.`)
      setHoldOpen(false)
      setHoldReason("")
      result.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setHoldPending(false)
    }
  }

  async function releaseHold() {
    setHoldPending(true)
    try {
      await th.admin.releaseExtension(extension.namespace, extension.id)
      toast.success(`@${extension.namespace}/${extension.id} is public again.`)
      setHoldOpen(false)
      result.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setHoldPending(false)
    }
  }

  async function toggleFollow() {
    if (!user) return
    setFollowPending(true)
    try {
      const state = follower
        ? await th.extensions.unfollow(extension.namespace, extension.id)
        : await th.extensions.follow(extension.namespace, extension.id)
      toast.success(
        state.following
          ? `You now follow @${extension.namespace}/${extension.id}.`
          : `You stopped following @${extension.namespace}/${extension.id}.`
      )
      result.reload()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setFollowPending(false)
    }
  }

  async function submitAdvisory(event: React.FormEvent) {
    event.preventDefault()
    const message = advisoryMessage.trim()
    if (!message) return
    setAdvisoryPending(true)
    try {
      const sent = await th.admin.sendAdvisory(
        extension.namespace,
        extension.id,
        {
          message,
        }
      )
      toast.success(
        `Advisory sent to ${sent.notified} ${sent.notified === 1 ? "follower" : "followers"}.`
      )
      setAdvisoryOpen(false)
      setAdvisoryMessage("")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setAdvisoryPending(false)
    }
  }

  return (
    <div
      className="flex flex-col gap-6"
      style={extensionThemeVars(extension.color1)}
    >
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Link to="/explore" className="hover:text-foreground">
          Browse
        </Link>
        <span aria-hidden="true">/</span>
        <Link to={`/@${extension.namespace}`} className="hover:text-foreground">
          @{extension.namespace}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground">{extension.id}</span>
      </nav>

      <header
        className="flex flex-col gap-4 rounded-lg border p-4 sm:p-5"
        style={{
          backgroundColor: "var(--extension-soft)",
          borderColor: "var(--extension-border)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <ExtensionIcon
              name={extension.name}
              color1={extension.color1}
              size="xl"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight break-words">
                  {extension.name}
                </h1>
                <Badge variant="outline" className="font-mono">
                  v{extension.version}
                </Badge>
                {latest?.status === "deprecated" ? (
                  <Badge variant="destructive">deprecated</Badge>
                ) : null}
                {unpublished ? (
                  <VersionStatusBadge status={latest?.status ?? "pending"} />
                ) : null}
              </div>
              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                {extension.description || "No description yet."}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <UserAvatar
                  name={primaryOwner?.display_name ?? extension.namespace}
                  src={primaryOwner?.avatarUrl}
                  size="sm"
                />
                <span>
                  By{" "}
                  <Link
                    to={`/@${extension.namespace}`}
                    className="inline-flex items-center gap-0.5 text-foreground hover:underline"
                  >
                    @{extension.namespace}
                    {primaryOwner?.verified ? (
                      <BadgeCheckIcon
                        className="size-3.5 text-primary"
                        aria-label="Verified publisher"
                      />
                    ) : null}
                  </Link>
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatDate(extension.publishedAt)}</span>
                <span aria-hidden="true">·</span>
                <span title={extension.license}>
                  {licenseName(extension.license)}
                </span>
                {extension.rating && extension.rating.count > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <a href="#reviews" className="hover:underline">
                      <StarRating
                        value={extension.rating.average}
                        count={extension.rating.count}
                      />
                    </a>
                  </>
                ) : null}
              </div>
              {extension.category ||
              (extension.tags && extension.tags.length > 0) ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {extension.category ? (
                    <Link
                      to={`/explore?category=${encodeURIComponent(extension.category)}`}
                    >
                      <Badge variant="secondary">
                        {categoryLabel(extension.category)}
                      </Badge>
                    </Link>
                  ) : null}
                  {extension.tags?.map((tag) => (
                    <Link
                      key={tag}
                      to={`/explore?tag=${encodeURIComponent(tag)}`}
                    >
                      <Badge variant="outline">#{tag}</Badge>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {unpublished ? null : (
              <>
                {user ? (
                  <Button
                    variant="outline"
                    onClick={() => void toggleFollow()}
                    disabled={followPending}
                  >
                    {follower ? <UserCheckIcon /> : <UserPlusIcon />}
                    {follower ? "Following" : "Follow"}
                  </Button>
                ) : (
                  <ButtonLink
                    variant="outline"
                    to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}
                  >
                    <UserPlusIcon /> Follow
                  </ButtonLink>
                )}
                <Button
                  variant="outline"
                  onClick={() => void handleSave()}
                  disabled={saving}
                >
                  {saved ? <BookmarkCheckIcon /> : <BookmarkIcon />}
                  {saved ? "Saved" : "Save"}
                </Button>
                {user ? (
                  <Button
                    variant="outline"
                    onClick={() => setCollectionOpen(true)}
                  >
                    <FolderPlusIcon /> Add to collection
                  </Button>
                ) : null}
                {latest?.sourcePublic ? (
                  <ButtonLink
                    variant="outline"
                    to={`/@${extension.namespace}/${extension.id}/source`}
                  >
                    <FileCodeIcon /> Source files
                  </ButtonLink>
                ) : null}
                <Button
                  onClick={() => void handleDownload(extension.version)}
                  disabled={downloading !== null}
                >
                  <DownloadIcon />
                  {downloading ? "Downloading…" : "Download file"}
                </Button>
              </>
            )}
            {isOwner ? (
              <ButtonLink
                variant="ghost"
                to={`/@${extension.namespace}/${extension.id}/manage`}
              >
                <SettingsIcon /> Manage
              </ButtonLink>
            ) : null}
            {isAdmin && !unpublished ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setAdvisoryMessage("")
                    setAdvisoryOpen(true)
                  }}
                >
                  <MegaphoneIcon /> Advisory
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setHoldReason("")
                    setHoldOpen(true)
                  }}
                >
                  <ShieldAlertIcon />
                  {extension.hold ? "Release hold" : "Hold extension"}
                </Button>
              </>
            ) : null}
            {unpublished ? null : (
              <ReportDialog
                targetType="extension"
                targetNamespace={extension.namespace}
                targetExtensionId={extension.id}
              />
            )}
          </div>
        </div>
      </header>

      {unpublished ? (
        <Alert>
          <HourglassIcon />
          <AlertTitle>
            {latest?.status === "rejected"
              ? "A moderator asked for changes"
              : "This project is waiting for review"}
          </AlertTitle>
          <AlertDescription>
            {latest?.status === "rejected"
              ? latest.rejectionReason ||
                "The release needs changes before it can be published."
              : "This release is reviewed before it joins the registry, so there is nothing to install yet."}{" "}
            Only the owners of @{extension.namespace} can see this page.{" "}
            {isOwner ? (
              <Link
                to={`/@${extension.namespace}/${extension.id}/manage?tab=releases`}
              >
                Manage releases
              </Link>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {extension.hold ? (
        <Alert variant="destructive">
          <ShieldAlertIcon />
          <AlertTitle>This extension is on hold</AlertTitle>
          <AlertDescription>
            {extension.hold.reason}{" "}
            {extension.hold.until
              ? `The hold ends ${formatDate(extension.hold.until)}. `
              : ""}
            It is hidden from the public, and publishing, transfers, and owner
            changes are blocked until an administrator lifts the hold. Only
            owners and administrators can see this page.
          </AlertDescription>
        </Alert>
      ) : null}

      {extension.isUnsandboxed ? (
        <Alert>
          <ShieldAlertIcon />
          <AlertTitle>This extension can run outside the sandbox</AlertTitle>
          <AlertDescription>
            Its author says it needs access beyond the normal extension sandbox.
            Only install it if you trust the source. TurboWarp can’t load an
            unsandboxed extension from a link; use PenguinMod or MistWarp, or
            download the file and load it locally.
          </AlertDescription>
        </Alert>
      ) : null}

      {latest?.deprecation ? (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>Deprecated in v{latest.version}</AlertTitle>
          <AlertDescription>{latest.deprecation}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="flex min-w-0 flex-col gap-8">
          {unpublished ? null : (
            <section className="rounded-lg border bg-muted/20 p-4 sm:p-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">
                  Install in TurboWarp, PenguinMod, or MistWarp
                </h2>
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                  Copy the install link for the editor you use, then add it to
                  that editor’s extension loader. You can also download the
                  compiled file and load it locally.
                </p>
              </div>
              {distTags.length > 0 ? (
                <div className="mt-4 flex flex-col gap-1.5 sm:max-w-xs">
                  <Label htmlFor="install-channel">Release channel</Label>
                  <Select
                    items={channelItems}
                    value={selectedTag ?? "latest"}
                    onValueChange={(value) =>
                      setInstallRef(value === "latest" ? null : value)
                    }
                  >
                    <SelectTrigger id="install-channel" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {channelItems.map((entry) => (
                        <SelectItem key={entry.value} value={entry.value}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {TARGETS.filter((target) =>
                  declaredTargets.has(target.value)
                ).map((target) => {
                  const unavailable =
                    target.value === "turbowarp" &&
                    extension.isUnsandboxed === true
                  return (
                    <InstallTarget
                      key={target.value}
                      name={target.label}
                      available={!unavailable}
                      description={
                        unavailable
                          ? "Not available for unsandboxed extensions. Download the file and load it locally instead."
                          : target.value === "turbowarp"
                            ? "Use the link in TurboWarp’s extension loader."
                            : "Loads sandboxed and unsandboxed extensions from a link."
                      }
                      installUrl={installUrl}
                    />
                  )
                })}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    Use it in a Triflare Fx project
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Run this once in your project to vendor the compiled file:
                  </p>
                  <code className="mt-1 block truncate font-mono text-xs text-muted-foreground">
                    {fxCommand}
                  </code>
                </div>
                <CopyButton value={fxCommand} label="Copy Fx command" />
              </div>
              <ol className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
                {[
                  "Copy the link for your editor.",
                  "Open its extension loader.",
                  "Paste the link and confirm.",
                ].map((step, index) => (
                  <li key={step} className="flex items-start gap-2">
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border bg-background font-mono text-3xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="text-muted-foreground">{step}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs text-muted-foreground">
                Looking for a different release? Download it from the list
                below, or read the{" "}
                <Link
                  to="/developers"
                  className="text-foreground hover:underline"
                >
                  install guide
                </Link>
                .
              </p>
            </section>
          )}

          <section id="releases" className="flex scroll-mt-20 flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">
                  Releases
                </h2>
                <p className="text-sm text-muted-foreground">
                  {unpublished
                    ? "Every release in this project, newest first. Nothing here is downloadable until a moderator publishes it."
                    : "Every published release, newest first. Download counts start when someone installs the compiled file."}
                </p>
              </div>
              {Object.keys(tags).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(tags).map(([tag, version]) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className="font-mono text-2xs"
                    >
                      {tag} → {version}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Release</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">
                      Downloads
                    </TableHead>
                    <TableHead className="hidden sm:table-cell">
                      Published
                    </TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {extension.versions.map((version) => (
                    <VersionRow
                      key={version.version}
                      id={`v-${version.version}`}
                      version={version}
                      downloading={downloading === version.version}
                      onDownload={() => void handleDownload(version.version)}
                      canViewSource={isOwner}
                      onViewSource={() => setSourceTarget(version)}
                      sourceHref={
                        version.sourcePublic
                          ? `/@${extension.namespace}/${extension.id}/source?version=${encodeURIComponent(version.version)}`
                          : undefined
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>

          {unpublished ? null : (
            <ReviewsSection
              namespace={extension.namespace}
              id={extension.id}
              isOwner={ownsExtension}
              onChanged={result.reload}
            />
          )}
        </div>

        <aside className="flex flex-col gap-6">
          <section className="rounded-lg border p-4">
            <h2 className="text-sm font-medium">Details</h2>
            <dl className="mt-3 flex flex-col gap-2 text-sm">
              <DetailRow
                label="License"
                value={licenseName(extension.license)}
              />
              <DetailRow
                label="Latest release"
                value={extension.version}
                mono
              />
              <DetailRow
                label="Downloads"
                value={formatNumber(extension.downloads)}
                mono
              />
              <DetailRow
                label="Followers"
                value={formatNumber(extension.followers ?? 0)}
                mono
              />
              <DetailRow
                label={unpublished ? "Submitted" : "Published"}
                value={formatDate(extension.publishedAt)}
              />
              <DetailRow
                label="Releases"
                value={String(extension.versions.length)}
                mono
              />
              <DetailRow
                label="Sandbox"
                value={
                  extension.isUnsandboxed === true
                    ? "Outside sandbox"
                    : extension.isUnsandboxed === false
                      ? "Sandboxed"
                      : "Not specified"
                }
              />
            </dl>
          </section>

          <section className="rounded-lg border p-4">
            <h2 className="text-sm font-medium">Owners</h2>
            <ul className="mt-3 flex flex-col gap-1">
              {owners.map((owner) => (
                <li key={owner.namespace}>
                  <Link
                    to={`/@${owner.namespace}`}
                    className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted"
                  >
                    <UserAvatar
                      name={owner.display_name}
                      src={owner.avatarUrl}
                      size="sm"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 truncate text-sm">
                        {owner.display_name}
                        {owner.verified ? (
                          <BadgeCheckIcon
                            className="size-3.5 shrink-0 text-primary"
                            aria-label="Verified publisher"
                          />
                        ) : null}
                      </span>
                      <span className="block font-mono text-2xs text-muted-foreground">
                        @{owner.namespace}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {unpublished ? null : (
            <section className="rounded-lg border p-4">
              <h2 className="text-sm font-medium">Badge for your project</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Add this markdown to a README or project page.
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                <Label htmlFor="badge-field" className="text-xs">
                  Badge contents
                </Label>
                <Select
                  items={BADGE_FIELDS}
                  value={badgeField}
                  onValueChange={(value) => setBadgeField(value as BadgeField)}
                >
                  <SelectTrigger id="badge-field" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BADGE_FIELDS.map((field) => (
                      <SelectItem key={field.value} value={field.value}>
                        {field.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <img
                src={badgeSrc}
                alt={`${extension.id} badge`}
                className="mt-2 h-5"
              />
              <CopyButton
                className="mt-2 w-full"
                value={badgeMarkdown}
                label="Copy badge markdown"
              />
              <a
                href={badgeSrc}
                target="_blank"
                rel="noreferrer"
                className="mt-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <ExternalLinkIcon className="size-3.5" /> View SVG badge
              </a>
            </section>
          )}
        </aside>
      </div>

      <SourceViewerDialog
        key={`${extension.namespace}/${extension.id}/${sourceTarget?.version ?? "none"}`}
        open={sourceTarget !== null}
        onOpenChange={(open) => !open && setSourceTarget(null)}
        namespace={extension.namespace}
        id={extension.id}
        version={sourceTarget?.version ?? ""}
        label={sourceTarget ? `v${sourceTarget.version}` : undefined}
      />

      <Dialog
        open={advisoryOpen}
        onOpenChange={(open) => {
          setAdvisoryOpen(open)
          if (!open) setAdvisoryMessage("")
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Send an advisory for @{extension.namespace}/{extension.id}
            </DialogTitle>
            <DialogDescription>
              Everyone following this extension or its author gets a
              notification. Use it for a security or safety warning.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitAdvisory} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="advisory-message">Message</Label>
              <Textarea
                id="advisory-message"
                value={advisoryMessage}
                onChange={(event) => setAdvisoryMessage(event.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="What users should know or do"
                required
              />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setAdvisoryOpen(false)}
                disabled={advisoryPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={advisoryPending}>
                {advisoryPending ? "Sending…" : "Send advisory"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={holdOpen}
        onOpenChange={(open) => {
          setHoldOpen(open)
          if (!open) setHoldReason("")
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {extension.hold
                ? `Release hold on @${extension.namespace}/${extension.id}?`
                : `Hold @${extension.namespace}/${extension.id}?`}
            </DialogTitle>
            <DialogDescription>
              {extension.hold
                ? "The extension becomes public again and its owners can publish and manage it."
                : "The extension is hidden from search, downloads, and badges. Its owners cannot publish or change access until you release the hold."}
            </DialogDescription>
          </DialogHeader>
          {extension.hold ? (
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setHoldOpen(false)}
                disabled={holdPending}
              >
                Cancel
              </Button>
              <Button onClick={() => void releaseHold()} disabled={holdPending}>
                {holdPending ? "Saving…" : "Release hold"}
              </Button>
            </DialogFooter>
          ) : (
            <form onSubmit={submitHold} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="hold-reason">Reason</Label>
                <Textarea
                  id="hold-reason"
                  value={holdReason}
                  onChange={(event) => setHoldReason(event.target.value)}
                  rows={3}
                  placeholder="Shown to the owners in a notification"
                  required
                />
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setHoldOpen(false)}
                  disabled={holdPending}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={holdPending}>
                  {holdPending ? "Saving…" : "Hold extension"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {user ? (
        <AddToCollectionDialog
          open={collectionOpen}
          onOpenChange={setCollectionOpen}
          namespace={extension.namespace}
          extensionId={extension.id}
          onChanged={() => result.reload()}
        />
      ) : null}
    </div>
  )
}

function getPlatformLink(name: string, installUrl: string) {
  try {
    const encoded = encodeURIComponent(installUrl)
    if (name === "TurboWarp") {
      return `https://turbowarp.org/editor?extension=${encoded}`
    }
    if (name === "PenguinMod") {
      return `https://penguinmod.com/editor?extension=${encoded}`
    }
    if (name === "MistWarp") {
      return `https://warp.mistium.com/editor?extension=${encoded}`
    }
  } catch {
    // fall through to original
  }
  return installUrl
}

function InstallTarget({
  name,
  available,
  description,
  installUrl,
}: {
  name: string
  available: boolean
  description: string
  installUrl: string
}) {
  const platformUrl = getPlatformLink(name, installUrl)
  return (
    <div className="flex flex-col gap-2 rounded-md border bg-background p-3">
      <div>
        <p className="text-sm font-medium">{name}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <CopyButton
        className="mt-auto w-full"
        value={platformUrl}
        label={`Copy ${name} link`}
        disabled={!available}
      />
    </div>
  )
}

function DetailRow({
  label,
  value,
  mono,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono text-xs" : "text-right text-sm"}>
        {value}
      </dd>
    </div>
  )
}

function VersionRow({
  id,
  version,
  downloading,
  onDownload,
  canViewSource,
  onViewSource,
  sourceHref,
}: {
  id?: string
  version: VersionInfo
  downloading: boolean
  onDownload: () => void
  canViewSource: boolean
  onViewSource: () => void
  sourceHref?: string
}) {
  // A release that is still waiting has no compiled file to hand out, so the
  // download affordance is only there once the registry has published one.
  const downloadable = Boolean(
    version._links?.download ?? version.dist?.downloadUrl
  )

  return (
    <TableRow id={id} className="scroll-mt-20">
      <TableCell className="align-middle font-mono text-xs">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>{version.version}</span>
          {version.sourceReview ? (
            <Badge
              variant={
                version.sourceReview.status === "flagged"
                  ? "destructive"
                  : "outline"
              }
            >
              {version.sourceReview.status === "flagged"
                ? "Source flagged"
                : "Source reviewed"}
            </Badge>
          ) : null}
        </div>
        <span className="mt-1 block font-sans text-2xs text-muted-foreground sm:hidden">
          {formatNumber(version.downloads)} downloads
        </span>
        {version.changelog ? (
          <details className="mt-1 font-sans">
            <summary className="cursor-pointer text-2xs text-muted-foreground">
              Changes
            </summary>
            <p className="mt-1 max-w-xs text-2xs whitespace-pre-line text-muted-foreground">
              {version.changelog}
            </p>
          </details>
        ) : null}
      </TableCell>
      <TableCell>
        <VersionStatusBadge status={version.status} />
      </TableCell>
      <TableCell className="hidden text-right font-mono text-xs sm:table-cell">
        {formatNumber(version.downloads)}
      </TableCell>
      <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
        {formatDate(version.publishedAt ?? version.createdAt)}
      </TableCell>
      <TableCell className="text-right whitespace-normal">
        <div className="flex flex-wrap justify-end gap-1">
          {sourceHref ? (
            <Link
              to={sourceHref}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <FileCodeIcon className="size-3.5" /> Source files
            </Link>
          ) : null}
          {canViewSource && version._links?.source ? (
            <Button variant="ghost" size="xs" onClick={onViewSource}>
              <FileCodeIcon /> Source
            </Button>
          ) : null}
          {downloadable ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={onDownload}
              disabled={downloading}
            >
              <DownloadIcon /> {downloading ? "…" : "Download"}
            </Button>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  )
}
