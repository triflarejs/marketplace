import { useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  pending = false,
  confirmPhrase,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel?: string
  destructive?: boolean
  pending?: boolean
  /** When set, the confirm button stays disabled until this exact text is typed. */
  confirmPhrase?: string
  onConfirm: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <ConfirmBody
          title={title}
          description={description}
          confirmLabel={confirmLabel}
          destructive={destructive}
          pending={pending}
          confirmPhrase={confirmPhrase}
          onConfirm={onConfirm}
        />
      </AlertDialogContent>
    </AlertDialog>
  )
}

// The body only mounts while the dialog is open, so the typed text starts empty
// every time without an effect resetting it.
function ConfirmBody({
  title,
  description,
  confirmLabel,
  destructive,
  pending,
  confirmPhrase,
  onConfirm,
}: {
  title: string
  description: string
  confirmLabel: string
  destructive: boolean
  pending: boolean
  confirmPhrase?: string
  onConfirm: () => void
}) {
  const [typed, setTyped] = useState("")
  const matched = !confirmPhrase || typed.trim() === confirmPhrase

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>

      {confirmPhrase ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm-phrase">
            Type <span className="font-mono">{confirmPhrase}</span> to confirm
          </Label>
          <Input
            id="confirm-phrase"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-describedby="confirm-phrase-help"
          />
          <p id="confirm-phrase-help" className="text-xs text-muted-foreground">
            This cannot be undone, so it asks for the exact name.
          </p>
        </div>
      ) : null}

      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          variant={destructive ? "destructive" : "default"}
          onClick={onConfirm}
          disabled={pending || !matched}
        >
          {pending ? "Working…" : confirmLabel}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  )
}
