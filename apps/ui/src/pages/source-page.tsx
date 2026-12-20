import {
  ArrowLeftIcon,
  FileCodeIcon,
  FileWarningIcon,
  GitCompareIcon,
  ShieldCheckIcon,
} from "lucide-react"
import { useState } from "react"
import { Link, useParams, useSearchParams } from "react-router"

import { EmptyState, ErrorState } from "@/components/common/async-state"
import { ButtonLink } from "@/components/common/button-link"
import { CopyButton } from "@/components/common/copy-button"
import { PageHeader } from "@/components/common/page-header"
import { NotFoundPage } from "@/pages/not-found-page"
import { SourceCode } from "@/components/sources/source-code"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useAsync } from "@/hooks/use-async"
import { formatBytes, formatDate } from "@/lib/format"
import { th } from "@/lib/registry"
import { cn } from "@/lib/utils"

export function SourcePage() {
  const { namespace: handle = "", id = "" } = useParams()
  const namespace = handle.startsWith("@") ? handle.slice(1) : ""
  if (!namespace) {
    return <NotFoundPage />
  }
  return <SourceView key={`${namespace}/${id}`} namespace={namespace} id={id} />
}

function SourceView({ namespace, id }: { namespace: string; id: string }) {
  const [params, setParams] = useSearchParams()
  const requestedVersion = params.get("version") ?? ""
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [compareWith, setCompareWith] = useState<string>("")
  const [selectedDiffPath, setSelectedDiffPath] = useState<string | null>(null)

  const extensionResult = useAsync(
    (signal) => th.extensions.get(namespace, id, { signal }),
    [namespace, id]
  )

  const extension = extensionResult.data
  const versions = extension?.versions ?? []
  const selectedVersion =
    versions.find((version) => version.version === requestedVersion)?.version ??
    versions[0]?.version ??
    ""

  const filesResult = useAsync(
    async (signal) => {
      if (!selectedVersion) return null
      try {
        return await th.extensions.versions.sourceFiles(
          namespace,
          id,
          selectedVersion,
          { signal }
        )
      } catch (error) {
        const status = (error as { status?: number })?.status
        if (status === 404) return null
        throw error
      }
    },
    [namespace, id, selectedVersion]
  )

  const files = filesResult.data?.files ?? []
  const activeFile =
    files.find((file) => file.path === selectedPath) ?? files[0]
  const fileResult = useAsync(
    async (signal) => {
      if (!selectedVersion || !activeFile) return null
      return th.extensions.versions.sourceFile(
        namespace,
        id,
        selectedVersion,
        activeFile.path,
        {
          signal,
        }
      )
    },
    [namespace, id, selectedVersion, activeFile?.path]
  )

  const compareOptions = versions.filter(
    (version) => version.version !== selectedVersion
  )
  const diffResult = useAsync(
    async (signal) => {
      if (!selectedVersion || !compareWith) return null
      try {
        return await th.extensions.versions.sourceDiff(
          namespace,
          id,
          selectedVersion,
          compareWith,
          { signal }
        )
      } catch (error) {
        const status = (error as { status?: number })?.status
        if (status === 404) return null
        throw error
      }
    },
    [namespace, id, selectedVersion, compareWith]
  )

  function changeVersion(value: string) {
    const next = new URLSearchParams(params)
    next.set("version", value)
    setParams(next, { replace: true })
    setSelectedPath(null)
    setCompareWith("")
    setSelectedDiffPath(null)
  }

  if (extensionResult.status === "error") {
    return (
      <ErrorState
        message={extensionResult.error ?? "We couldn’t load this extension."}
        onRetry={extensionResult.reload}
      />
    )
  }
  if (extensionResult.status === "loading" || !extension) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-4 w-52" />
        <Skeleton className="h-9 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const source = filesResult.data
  const changedFiles = diffResult.data?.files ?? []
  const activeDiff =
    changedFiles.find((file) => file.path === selectedDiffPath) ??
    changedFiles[0]
  const maxCompareOptions = compareOptions.map((version) => ({
    value: version.version,
    label: `v${version.version}`,
  }))

  return (
    <div className="flex flex-col gap-5">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Link to="/explore" className="hover:text-foreground">
          Browse
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          to={`/@${extension.namespace}/${extension.id}`}
          className="hover:text-foreground"
        >
          @{extension.namespace}/{extension.id}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground">Source</span>
      </nav>

      <PageHeader
        eyebrow={`@${extension.namespace}/${extension.id}`}
        title={`Source for ${extension.name}`}
        description="Read the files the author published. The registry compiles these itself, so this is the source behind the published build."
        actions={
          <ButtonLink
            variant="outline"
            to={`/@${extension.namespace}/${extension.id}`}
          >
            <ArrowLeftIcon /> Back to extension
          </ButtonLink>
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-full flex-col gap-1.5 sm:w-56">
          <label
            htmlFor="source-version"
            className="text-xs text-muted-foreground"
          >
            Version
          </label>
          <Select
            items={versions.map((version) => ({
              value: version.version,
              label: `v${version.version}`,
            }))}
            value={selectedVersion}
            onValueChange={(value) => value && changeVersion(value)}
          >
            <SelectTrigger id="source-version" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {versions.map((version) => (
                <SelectItem key={version.version} value={version.version}>
                  v{version.version}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {source ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">
              sha256:{source.digest.slice(0, 16)}…
            </span>
            <CopyButton value={source.digest} label="Copy digest" />
            {source.review ? (
              <Badge
                variant={
                  source.review.status === "flagged" ? "destructive" : "outline"
                }
                title={`Reviewed ${formatDate(source.review.reviewedAt)}`}
              >
                <ShieldCheckIcon />
                {source.review.status === "flagged"
                  ? "Source flagged"
                  : "Source reviewed"}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      {filesResult.status === "error" ? (
        <ErrorState
          message={filesResult.error ?? "We couldn’t load the source."}
          onRetry={filesResult.reload}
        />
      ) : filesResult.status === "loading" ? (
        <Skeleton className="h-64 w-full" />
      ) : !source ? (
        <EmptyState
          title="This source is not public"
          description="The author has not made this release’s source public. Owners can still download the archive from the releases list."
          action={
            <ButtonLink
              variant="outline"
              to={`/@${extension.namespace}/${extension.id}`}
            >
              Back to extension
            </ButtonLink>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="flex max-h-72 flex-col rounded-md border p-1 lg:max-h-[70vh]">
            <p className="px-2 py-1 font-mono text-2xs text-muted-foreground">
              {files.length} {files.length === 1 ? "file" : "files"}
            </p>
            <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              {files.map((file) => (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left font-mono text-2xs hover:bg-muted",
                      activeFile?.path === file.path &&
                        "bg-muted text-foreground"
                    )}
                    title={file.path}
                  >
                    <FileCodeIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 truncate">{file.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <div className="flex min-h-0 min-w-0 flex-col gap-2">
            {activeFile ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 truncate font-mono text-xs">
                    {activeFile.path}
                  </p>
                  <div className="flex items-center gap-2 text-2xs text-muted-foreground">
                    <span>{formatBytes(activeFile.size)}</span>
                    <CopyButton
                      value={activeFile.sha256}
                      label="Copy file hash"
                    />
                  </div>
                </div>
                {fileResult.status === "error" ? (
                  <ErrorState
                    message={fileResult.error ?? "We couldn’t load the file."}
                    onRetry={fileResult.reload}
                  />
                ) : fileResult.status === "loading" || !fileResult.data ? (
                  <Skeleton className="h-64 w-full" />
                ) : fileResult.data.binary ? (
                  <div className="flex min-h-64 flex-1 flex-col items-center justify-center gap-2 rounded-md border bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                    <FileWarningIcon className="size-5" />
                    Binary file · {formatBytes(fileResult.data.size)}
                  </div>
                ) : (
                  <>
                    <SourceCode
                      path={fileResult.data.path}
                      code={fileResult.data.text}
                    />
                    {fileResult.data.truncated ? (
                      <p className="text-2xs text-muted-foreground">
                        Showing the first part of this large file.
                      </p>
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                No readable files in this source archive.
              </p>
            )}

            <section className="mt-4 flex flex-col gap-3 border-t pt-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                  <label
                    htmlFor="compare-version"
                    className="text-xs text-muted-foreground"
                  >
                    Compare with another version
                  </label>
                  <Select
                    items={maxCompareOptions}
                    value={compareWith || undefined}
                    onValueChange={(value) => {
                      setCompareWith(value ?? "")
                      setSelectedDiffPath(null)
                    }}
                  >
                    <SelectTrigger id="compare-version" className="w-full">
                      <SelectValue placeholder="Choose a version" />
                    </SelectTrigger>
                    <SelectContent>
                      {maxCompareOptions.map((entry) => (
                        <SelectItem key={entry.value} value={entry.value}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {compareWith ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCompareWith("")
                      setSelectedDiffPath(null)
                    }}
                  >
                    Clear comparison
                  </Button>
                ) : null}
              </div>

              {compareWith ? (
                diffResult.status === "error" ? (
                  <ErrorState
                    message={
                      diffResult.error ?? "We couldn’t compare the sources."
                    }
                    onRetry={diffResult.reload}
                  />
                ) : diffResult.status === "loading" ? (
                  <Skeleton className="h-48 w-full" />
                ) : !diffResult.data ? (
                  <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                    One of these versions does not publish its source.
                  </p>
                ) : changedFiles.length === 0 ? (
                  <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                    <GitCompareIcon className="mx-auto mb-2 size-5" />
                    The source is identical between v{selectedVersion} and v
                    {compareWith}.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
                    <ul className="flex max-h-72 flex-col overflow-y-auto rounded-md border p-1">
                      {changedFiles.map((file) => (
                        <li key={file.path}>
                          <button
                            type="button"
                            onClick={() => setSelectedDiffPath(file.path)}
                            className={cn(
                              "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left font-mono text-2xs hover:bg-muted",
                              activeDiff?.path === file.path && "bg-muted"
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate">
                              {file.path}
                            </span>
                            <span className="shrink-0 text-3xs">
                              {file.status === "added"
                                ? "added"
                                : file.status === "removed"
                                  ? "removed"
                                  : `+${file.additions} −${file.deletions}`}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {activeDiff ? (
                      <div className="min-w-0">
                        <p className="mb-1 font-mono text-xs">
                          {activeDiff.path}
                        </p>
                        {activeDiff.tooLarge ? (
                          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                            This file is too large to show a line diff.
                          </p>
                        ) : activeDiff.binary ? (
                          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                            Binary file changed.
                          </p>
                        ) : (
                          <div className="max-h-[50vh] overflow-auto rounded-md border font-mono text-xs">
                            {activeDiff.hunks?.map((hunk, index) => (
                              <div
                                key={index}
                                className="border-b last:border-b-0"
                              >
                                <p className="bg-muted px-2 py-1 text-2xs text-muted-foreground">
                                  {hunk.header}
                                </p>
                                {hunk.lines.map((line, lineIndex) => (
                                  <div
                                    key={lineIndex}
                                    className={cn(
                                      "flex gap-2 px-2 whitespace-pre",
                                      line.type === "add" &&
                                        "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                                      line.type === "del" &&
                                        "bg-destructive/10 text-destructive"
                                    )}
                                  >
                                    <span className="w-4 shrink-0 text-muted-foreground select-none">
                                      {line.type === "add"
                                        ? "+"
                                        : line.type === "del"
                                          ? "−"
                                          : " "}
                                    </span>
                                    <span>{line.text}</span>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                )
              ) : null}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
