import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  PlusIcon,
  ServerIcon,
  TrashIcon,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import type {
  AvailableDriver,
  DriverInstance,
  DriverInstanceInput,
  DriverKind,
  DriverOption,
  DriverTrigger,
  DriverTriggerField,
  ReplaceDriversResult,
  RunDriverTriggerResult,
} from "@/lib/api"
import { ApiError } from "@/lib/api/errors"

import { ErrorState, LoadingRows } from "@/components/common/async-state"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useAsync } from "@/hooks/use-async"
import { humanizeKind } from "@/lib/format"
import { adminKeys } from "@/lib/preload"
import { errorMessage, th } from "@/lib/registry"

function fieldText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (value === null || value === undefined) return ""
  return JSON.stringify(value)
}

// The drivers this registry runs on: auth, mail, storage and the rest. Each
// kind is a list of instances, and the list is what the form edits. A driver's
// settings come from the schema the server publishes with it, so a driver that
// grows an option is editable without a change here.
export function DriversSection() {
  const catalog = useAsync(
    (signal) => th.admin.listDrivers({ signal }),
    [],
    adminKeys.drivers
  )
  const [editing, setEditing] = useState<string | null>(null)
  const [activeTrigger, setActiveTrigger] = useState<{
    kindId: string
    kindLabel: string
    instance: DriverInstance
    trigger: DriverTrigger
  } | null>(null)
  // What the last save returned. The catalog reload is a second request; until
  // it lands, the section and a reopened form show the saved instances rather
  // than the ones the page loaded with.
  const [saved, setSaved] = useState<{
    kind: string
    instances: DriverInstance[]
    revision: number
  } | null>(null)

  // Once the reloaded catalog lands, it is the source of truth; drop the
  // optimistic copy from the last save so it cannot mask a newer revision.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaved(null)
  }, [catalog.data])

  // A soft reload rebuilds the drivers from the file; this reads the new
  // mixture without making the admin reload the document. The callback is held
  // in a ref so the listener is attached once, not on every render.
  const reloadCatalog = useRef(catalog.reload)
  useEffect(() => {
    reloadCatalog.current = catalog.reload
  })
  useEffect(() => {
    const handler = () => reloadCatalog.current()
    window.addEventListener("triflare:config-reloaded", handler)
    return () => window.removeEventListener("triflare:config-reloaded", handler)
  }, [])

  if (catalog.status === "error") {
    return (
      <ErrorState
        message={catalog.error ?? "We couldn’t load the drivers."}
        onRetry={catalog.reload}
      />
    )
  }

  if (catalog.status === "loading" && !catalog.data) {
    return <LoadingRows rows={4} />
  }

  const data = catalog.data
  if (!data) {
    return null
  }

  const kinds = Object.entries(data.drivers)
  const instancesOf = (id: string, entry: DriverKind): DriverInstance[] =>
    saved?.kind === id ? saved.instances : entry.instances
  const revisionOf = (id: string): number =>
    saved?.kind === id ? saved.revision : (data.revision[id] ?? 0)
  const openKind = editing
    ? {
        ...data.drivers[editing],
        instances: instancesOf(editing, data.drivers[editing]),
      }
    : undefined

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-base font-medium">
          <ServerIcon className="size-4" /> Drivers
        </h2>
        <p className="text-sm text-muted-foreground">
          What this registry uses to sign people in, send mail, and run
          everything else. A change is checked before it is applied, and some
          take effect only after a restart.
        </p>
      </div>

      <div className="divide-y rounded-lg border">
        {kinds.map(([id, entry]) => (
          <div
            key={id}
            className="flex flex-wrap items-start justify-between gap-3 p-4"
          >
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {entry.label}
                <Badge variant="secondary" className="font-mono text-3xs">
                  {id}
                </Badge>
              </p>
              <div className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">
                {instancesOf(id, entry).length === 0 ? (
                  <span>Nothing configured.</span>
                ) : (
                  instancesOf(id, entry).map((instance) => {
                    const descriptor = entry.available.find(
                      (candidate) => candidate.driver === instance.driver
                    )
                    const triggers = descriptor?.triggers ?? []
                    const instanceName =
                      instance.label || humanizeKind(instance.driver)
                    return (
                      <div
                        key={instance.id}
                        className="flex flex-wrap items-center gap-x-2 gap-y-1"
                      >
                        <span>
                          {instanceName}
                          {instance.state === "error" ? " · failing" : ""}
                        </span>
                        {triggers.length > 0 ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-6 px-2 text-2xs"
                                  aria-label={`Run a trigger for ${instanceName}`}
                                />
                              }
                            >
                              Actions <ChevronDownIcon className="size-3" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-56">
                              {triggers.map((trigger) => (
                                <DropdownMenuItem
                                  key={trigger.id}
                                  onClick={() =>
                                    setActiveTrigger({
                                      kindId: id,
                                      kindLabel: entry.label,
                                      instance,
                                      trigger,
                                    })
                                  }
                                >
                                  {trigger.label}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-2xs text-muted-foreground">
                revision {revisionOf(id)}
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Change the ${entry.label.toLowerCase()} drivers`}
                onClick={() => setEditing(id)}
              >
                Change
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog
        open={openKind !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          {openKind && editing ? (
            // Keyed by kind so switching kinds starts from that kind's stored
            // instances rather than from the last draft.
            <DriverEditor
              key={editing}
              kindId={editing}
              kind={openKind}
              onClose={() => setEditing(null)}
              onSaved={(result) => {
                setSaved({
                  kind: result.kind,
                  instances: result.instances,
                  revision: result.revision,
                })
                catalog.reload()
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={activeTrigger !== null}
        onOpenChange={(open) => {
          if (!open) setActiveTrigger(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          {activeTrigger ? (
            <TriggerDialog
              key={`${activeTrigger.kindId}:${activeTrigger.instance.id}:${activeTrigger.trigger.id}`}
              kindId={activeTrigger.kindId}
              kindLabel={activeTrigger.kindLabel}
              instance={activeTrigger.instance}
              trigger={activeTrigger.trigger}
              onClose={() => setActiveTrigger(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  )
}

// What the form holds. Option values are strings while they are being typed, so
// a number can be cleared; secrets never carry a stored value, only whether one
// is set.
interface DraftInstance {
  key: string
  id: string
  driver: string
  options: Record<string, string | boolean>
  secretSet: Record<string, boolean>
}

let draftSequence = 0
function nextKey(): string {
  draftSequence += 1
  return `driver-instance-${draftSequence}`
}

function descriptorFor(
  kind: DriverKind,
  driver: string
): AvailableDriver | undefined {
  return kind.available.find((entry) => entry.driver === driver)
}

function optionsFrom(
  descriptor: AvailableDriver | undefined,
  current: Record<string, unknown> = {}
): Record<string, string | boolean> {
  const options: Record<string, string | boolean> = {}
  for (const option of descriptor?.options ?? []) {
    const value = current[option.key]
    if (option.type === "boolean") {
      options[option.key] =
        typeof value === "boolean" ? value : option.default === true
      continue
    }
    options[option.key] =
      value === null || value === undefined || value === ""
        ? option.default === null || option.default === undefined
          ? ""
          : fieldText(option.default)
        : fieldText(value)
  }
  return options
}

function toDraft(instance: DriverInstance, kind: DriverKind): DraftInstance {
  const descriptor = descriptorFor(kind, instance.driver)
  const options: Record<string, string | boolean> = {}
  const secretSet: Record<string, boolean> = {}
  for (const option of descriptor?.options ?? []) {
    const value = instance.options[option.key]
    if (option.secret) {
      options[option.key] = ""
      secretSet[option.key] =
        (value as { set?: boolean } | undefined)?.set === true
      continue
    }
    options[option.key] =
      typeof value === "boolean"
        ? value
        : value === null || value === undefined
          ? ""
          : fieldText(value)
  }
  return {
    key: nextKey(),
    id: instance.id,
    driver: instance.driver,
    options,
    secretSet,
  }
}

function emptyDraft(kind: DriverKind): DraftInstance {
  const descriptor = kind.available[0]
  return {
    key: nextKey(),
    id: "",
    driver: descriptor?.driver ?? "",
    options: optionsFrom(descriptor),
    secretSet: {},
  }
}

// The body the endpoint takes. A blank option is left out rather than sent as
// an empty string: the server reads that as the driver's default, and for a
// secret it means "keep the one already stored".
function toPayload(
  drafts: DraftInstance[],
  kind: DriverKind
): DriverInstanceInput[] {
  return drafts.map((draft) => {
    const descriptor = descriptorFor(kind, draft.driver)
    const options: Record<string, unknown> = {}
    for (const option of descriptor?.options ?? []) {
      const value = draft.options[option.key]
      if (option.type === "boolean") {
        options[option.key] = value === true
        continue
      }
      const text = typeof value === "string" ? value.trim() : ""
      if (text === "") {
        // A stored secret the form never held goes back as the mask it was
        // given, which is how the server knows to keep it rather than clear it.
        if (option.secret && draft.secretSet[option.key]) {
          options[option.key] = { set: true }
        }
        continue
      }
      options[option.key] = option.type === "number" ? Number(text) : text
    }
    const id = draft.id.trim()
    return { ...(id ? { id } : {}), driver: draft.driver, options }
  })
}

function isMissingRequired(drafts: DraftInstance[], kind: DriverKind): boolean {
  return drafts.some((draft) =>
    (descriptorFor(kind, draft.driver)?.options ?? []).some((option) => {
      if (!option.required) return false
      if (option.type === "boolean") return false
      const value = draft.options[option.key]
      if (option.secret) {
        return value === "" && !draft.secretSet[option.key]
      }
      return typeof value !== "string" || value.trim() === ""
    })
  )
}

// The registry's own words, plus any field errors it named. The generic message
// a 5xx gets would hide a provider that refused its settings.
function describeFailure(error: unknown): string {
  if (error instanceof ApiError) {
    const errors = error.problem?.errors
    if (errors && errors.length > 0) {
      return errors
        .map((entry) => `${entry.field}: ${entry.message}`)
        .join("\n")
    }
    return error.message
  }
  return errorMessage(error)
}

function DriverEditor({
  kindId,
  kind,
  onClose,
  onSaved,
}: {
  kindId: string
  kind: DriverKind
  onClose: () => void
  onSaved: (result: ReplaceDriversResult) => void
}) {
  const [drafts, setDrafts] = useState<DraftInstance[]>(() =>
    kind.instances.map((instance) => toDraft(instance, kind))
  )
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<string | null>(null)

  function update(next: DraftInstance[]) {
    setDrafts(next)
    setFailure(null)
    setConfirmation(null)
  }

  function changeDriver(index: number, driver: string) {
    update(
      drafts.map((draft, current) =>
        current === index
          ? {
              ...draft,
              driver,
              options: optionsFrom(descriptorFor(kind, driver)),
              secretSet: {},
            }
          : draft
      )
    )
  }

  // secretSet keeps saying whether the registry holds a secret for the field,
  // not whether the input is empty: clearing what was typed has to fall back to
  // keeping the stored one, not to erasing it.
  function setOption(index: number, key: string, value: string | boolean) {
    update(
      drafts.map((draft, current) =>
        current === index
          ? { ...draft, options: { ...draft.options, [key]: value } }
          : draft
      )
    )
  }

  function setId(index: number, id: string) {
    update(
      drafts.map((draft, current) =>
        current === index ? { ...draft, id } : draft
      )
    )
  }

  function move(index: number, delta: number) {
    const target = index + delta
    if (target < 0 || target >= drafts.length) return
    const next = [...drafts]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    update(next)
  }

  function remove(index: number) {
    update(drafts.filter((_, current) => current !== index))
  }

  async function save(confirm = false) {
    setPending(true)
    setFailure(null)
    try {
      const result = await th.admin.replaceDrivers(kindId, {
        instances: toPayload(drafts, kind),
        ...(confirm ? { confirm: true } : {}),
      })
      toast.success(
        result.applied === "restart"
          ? "Drivers saved. Restart the process to apply them."
          : "Drivers updated."
      )
      onSaved(result)
      onClose()
    } catch (error) {
      // A change that would strand linked identities is refused until it is
      // confirmed; anything else is a failure to show as it came.
      if (
        !confirm &&
        error instanceof ApiError &&
        error.status === 409 &&
        error.problem?.title === "Confirmation Required"
      ) {
        setConfirmation(error.message)
        return
      }
      setFailure(describeFailure(error))
    } finally {
      setPending(false)
    }
  }

  const missingRequired = isMissingRequired(drafts, kind)

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change the {kind.label.toLowerCase()} drivers</DialogTitle>
        <DialogDescription>
          Instances are tried in this order: the first that accepts is used.
          Leave a secret blank to keep the one already stored — secrets are
          never shown.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3">
        {drafts.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            No instances. Nothing in this registry will work without one.
          </p>
        ) : null}

        {drafts.map((draft, index) => {
          const descriptor = descriptorFor(kind, draft.driver)
          return (
            <div
              key={draft.key}
              className="flex flex-col gap-3 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  items={kind.available.map((entry) => ({
                    value: entry.driver,
                    label: entry.label,
                  }))}
                  value={draft.driver}
                  onValueChange={(value) => changeDriver(index, String(value))}
                >
                  <SelectTrigger
                    className="w-52"
                    aria-label={`Driver for instance ${index + 1}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {kind.available.map((entry) => (
                      <SelectItem key={entry.driver} value={entry.driver}>
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={draft.id}
                  onChange={(event) => setId(index, event.target.value)}
                  placeholder={`${draft.driver} (auto)`}
                  aria-label={`Instance id ${index + 1}`}
                  className="w-40 font-mono text-xs"
                />
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Move up"
                    disabled={index === 0 || pending}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Move down"
                    disabled={index === drafts.length - 1 || pending}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove instance"
                    disabled={pending}
                    onClick={() => remove(index)}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              </div>

              {descriptor?.warning ? (
                <Alert>
                  <AlertTitle>Potentially unsafe driver</AlertTitle>
                  <AlertDescription>{descriptor.warning}</AlertDescription>
                </Alert>
              ) : null}

              {descriptor && descriptor.options.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {descriptor.options.map((option) => (
                    <OptionField
                      key={`${draft.key}-${option.key}`}
                      fieldId={`${draft.key}-${option.key}`}
                      option={option}
                      value={draft.options[option.key]}
                      secretIsSet={draft.secretSet[option.key] === true}
                      disabled={pending}
                      onChange={(value) => setOption(index, option.key, value)}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  This driver takes no settings.
                </p>
              )}
            </div>
          )
        })}

        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={kind.available.length === 0 || pending}
          onClick={() => update([...drafts, emptyDraft(kind)])}
        >
          <PlusIcon /> Add instance
        </Button>
      </div>

      {confirmation ? (
        <Alert>
          <AlertTitle>Confirm this change</AlertTitle>
          <AlertDescription>{confirmation}</AlertDescription>
        </Alert>
      ) : null}

      {failure ? (
        <Alert variant="destructive">
          <AlertTitle>That change was not applied</AlertTitle>
          <AlertDescription className="whitespace-pre-line">
            {failure}
          </AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        {missingRequired ? (
          <p className="mr-auto text-xs text-muted-foreground">
            Fill in the required settings first.
          </p>
        ) : null}
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        {confirmation ? (
          <Button onClick={() => void save(true)} disabled={pending}>
            {pending ? "Applying…" : "Apply anyway"}
          </Button>
        ) : (
          <Button
            onClick={() => void save()}
            disabled={pending || missingRequired}
          >
            {pending ? "Saving…" : "Save drivers"}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

function initialTriggerValues(
  trigger: DriverTrigger
): Record<string, string | boolean> {
  const values: Record<string, string | boolean> = {}
  for (const field of trigger.input) {
    if (field.type === "boolean") {
      values[field.key] = field.default === true
      continue
    }
    if (field.type === "select") {
      values[field.key] =
        typeof field.default === "string"
          ? field.default
          : (field.options?.[0]?.value ?? "")
      continue
    }
    values[field.key] =
      field.default === null || field.default === undefined
        ? ""
        : fieldText(field.default)
  }
  return values
}

function triggerMissingRequired(
  trigger: DriverTrigger,
  values: Record<string, string | boolean>
): boolean {
  return trigger.input.some((field) => {
    if (!field.required || field.type === "boolean") return false
    const value = values[field.key]
    return typeof value !== "string" || value.trim() === ""
  })
}

function triggerPayload(
  trigger: DriverTrigger,
  values: Record<string, string | boolean>
): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  for (const field of trigger.input) {
    const value = values[field.key]
    if (field.type === "boolean") {
      input[field.key] = value === true
      continue
    }
    const text = typeof value === "string" ? value.trim() : ""
    if (text === "") continue
    input[field.key] = field.type === "number" ? Number(text) : text
  }
  return input
}

function formatTriggerDetails(details: unknown): string {
  if (typeof details === "string") return details
  return JSON.stringify(details, null, 2) ?? ""
}

function TriggerDialog({
  kindId,
  kindLabel,
  instance,
  trigger,
  onClose,
}: {
  kindId: string
  kindLabel: string
  instance: DriverInstance
  trigger: DriverTrigger
  onClose: () => void
}) {
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    initialTriggerValues(trigger)
  )
  const [pending, setPending] = useState(false)
  const [armed, setArmed] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [result, setResult] = useState<RunDriverTriggerResult | null>(null)

  const instanceName = instance.label || humanizeKind(instance.driver)
  const missingRequired = triggerMissingRequired(trigger, values)

  function setValue(key: string, value: string | boolean) {
    setValues((previous) => ({ ...previous, [key]: value }))
    setFailure(null)
    setResult(null)
  }

  async function run() {
    for (const field of trigger.input) {
      if (field.type !== "number") continue
      const value = values[field.key]
      const text = typeof value === "string" ? value.trim() : ""
      if (text !== "" && !Number.isFinite(Number(text))) {
        setFailure(`${field.label} must be a number.`)
        return
      }
    }
    setPending(true)
    setFailure(null)
    setResult(null)
    try {
      const answer = await th.admin.runDriverTrigger(
        kindId,
        instance.id,
        trigger.id,
        { input: triggerPayload(trigger, values) }
      )
      setResult(answer)
      toast.success("Trigger completed.")
    } catch (error) {
      setFailure(describeFailure(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{trigger.label}</DialogTitle>
        <DialogDescription>
          {trigger.description ?? `Run this action on ${instanceName}.`}
        </DialogDescription>
      </DialogHeader>

      <p className="text-xs text-muted-foreground">
        {kindLabel} · {instanceName}{" "}
        <span className="font-mono">{instance.id}</span>
      </p>

      {trigger.input.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          This trigger takes no input.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {trigger.input.map((field) => {
            const fieldId = `trigger-${field.key}`
            const value = values[field.key]
            return (
              <TriggerField
                key={field.key}
                fieldId={fieldId}
                field={field}
                value={value}
                disabled={pending}
                onChange={(next) => setValue(field.key, next)}
              />
            )
          })}
        </div>
      )}

      {trigger.confirm && !armed ? (
        <p className="text-xs text-muted-foreground">
          This action can change data outside the registry. Review the input,
          then continue to run it.
        </p>
      ) : null}

      {trigger.confirm && armed ? (
        <Alert>
          <AlertTitle>Confirm this action</AlertTitle>
          <AlertDescription>
            Run “{trigger.label}” on {instanceName}? This can change data
            outside the registry.
          </AlertDescription>
        </Alert>
      ) : null}

      {result ? (
        <Alert>
          <AlertTitle>Trigger completed</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>{result.summary}</span>
            {result.details !== undefined ? (
              <pre className="max-h-60 overflow-auto rounded-lg border bg-muted/40 p-3 text-xs whitespace-pre-wrap">
                {formatTriggerDetails(result.details)}
              </pre>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {failure ? (
        <Alert variant="destructive">
          <AlertTitle>That trigger failed</AlertTitle>
          <AlertDescription className="whitespace-pre-line">
            {failure}
          </AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        {missingRequired ? (
          <p className="mr-auto text-xs text-muted-foreground">
            Fill in the required fields first.
          </p>
        ) : null}
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Close
        </Button>
        {trigger.confirm && !armed ? (
          <Button
            onClick={() => setArmed(true)}
            disabled={pending || missingRequired}
          >
            Continue
          </Button>
        ) : (
          <Button
            onClick={() => void run()}
            disabled={pending || missingRequired}
          >
            {pending ? "Running…" : result ? "Run again" : "Run trigger"}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

function TriggerField({
  fieldId,
  field,
  value,
  disabled,
  onChange,
}: {
  fieldId: string
  field: DriverTriggerField
  value: string | boolean | undefined
  disabled: boolean
  onChange: (value: string | boolean) => void
}) {
  if (field.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={fieldId} className="text-xs font-normal">
          {field.label}
        </Label>
        <Switch
          id={fieldId}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    )
  }

  if (field.type === "select") {
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={fieldId} className="text-xs font-normal">
          {field.label}
          {field.required ? " *" : ""}
        </Label>
        <Select
          items={(field.options ?? []).map((option) => ({
            value: option.value,
            label: option.label,
          }))}
          value={typeof value === "string" ? value : ""}
          onValueChange={(next) => onChange(String(next))}
        >
          <SelectTrigger id={fieldId} className="w-full" disabled={disabled}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(field.options ?? []).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {field.help ? (
          <p className="text-2xs text-muted-foreground">{field.help}</p>
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fieldId} className="text-xs font-normal">
        {field.label}
        {field.required ? " *" : ""}
      </Label>
      {field.type === "textarea" ? (
        <Textarea
          id={fieldId}
          rows={4}
          value={typeof value === "string" ? value : ""}
          placeholder={field.placeholder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
        />
      ) : (
        <Input
          id={fieldId}
          type={
            field.type === "email"
              ? "email"
              : field.type === "url"
                ? "url"
                : field.type === "number"
                  ? "number"
                  : "text"
          }
          value={typeof value === "string" ? value : ""}
          placeholder={field.placeholder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
        />
      )}
      {field.help ? (
        <p className="text-2xs text-muted-foreground">{field.help}</p>
      ) : null}
    </div>
  )
}

function OptionField({
  fieldId,
  option,
  value,
  secretIsSet,
  disabled,
  onChange,
}: {
  fieldId: string
  option: DriverOption
  value: string | boolean | undefined
  secretIsSet: boolean
  disabled: boolean
  onChange: (value: string | boolean) => void
}) {
  if (option.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={fieldId} className="text-xs font-normal">
          {option.label}
        </Label>
        <Switch
          id={fieldId}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    )
  }

  const placeholder = option.secret
    ? secretIsSet
      ? "Set — leave blank to keep"
      : "Not set"
    : option.default === null || option.default === undefined
      ? undefined
      : fieldText(option.default)

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fieldId} className="text-xs font-normal">
        {option.label}
      </Label>
      <Input
        id={fieldId}
        type={
          option.type === "secret"
            ? "password"
            : option.type === "number"
              ? "number"
              : "text"
        }
        value={typeof value === "string" ? value : ""}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
      />
    </div>
  )
}
