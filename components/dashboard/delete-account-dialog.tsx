"use client";

import { useRef, useState, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, Trash2Icon, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DELETE_ACCOUNT_CONFIRMATION, isDeleteAccountConfirmed } from "@/lib/account-deletion";
import { cn } from "@/lib/utils";

/**
 * Settings' "Delete account" confirmation. The button stays off until the
 * person types "syncv", so a stray click or tap can't delete an account. While
 * the deletion runs it can't be closed.
 */
export const DeleteAccountDialog = ({
  open,
  onOpenChange,
  deleting,
  activePlanName,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deleting: boolean;
  /** The paid plan being billed, if any, to say it will be cancelled. */
  activePlanName: string | null;
  /** Handed what was typed, which the server checks again. */
  onConfirm: (confirmation: string) => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (deleting ? null : onOpenChange(next))}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-slate-950/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <div className="pointer-events-none fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
          <Dialog.Content
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              inputRef.current?.focus();
            }}
            className="pointer-events-auto w-full rounded-t-2xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-4 sm:max-w-md sm:rounded-2xl sm:p-6 sm:data-[state=open]:zoom-in-95"
          >
            {/* Inside the content, so the typed text is cleared every time
                the dialog closes. */}
            <DeleteAccountForm
              inputRef={inputRef}
              deleting={deleting}
              activePlanName={activePlanName}
              onCancel={() => onOpenChange(false)}
              onConfirm={onConfirm}
            />
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

const DeleteAccountForm = ({
  inputRef,
  deleting,
  activePlanName,
  onCancel,
  onConfirm,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  deleting: boolean;
  activePlanName: string | null;
  onCancel: () => void;
  onConfirm: (confirmation: string) => void;
}) => {
  const [typed, setTyped] = useState("");
  const confirmed = isDeleteAccountConfirmed(typed);
  // Says so once what's typed can no longer become "syncv" (a capital S from
  // a phone keyboard, say), rather than leaving the button silently off.
  const offTrack = Boolean(typed.trim()) && !DELETE_ACCOUNT_CONFIRMATION.startsWith(typed.trim());

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmed && !deleting) onConfirm(typed);
      }}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
          <TriangleAlert className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <Dialog.Title className="text-lg font-semibold text-slate-900">
            Delete your account?
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm leading-relaxed text-slate-600">
            This permanently deletes your account and everything in it: your resumes, tracked
            jobs, saved jobs and interview practice. It can&apos;t be undone.
          </Dialog.Description>
        </div>
      </div>

      {activePlanName ? (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm leading-relaxed text-amber-900">
          Your <span className="font-semibold">{activePlanName}</span> subscription will be
          cancelled straight away, so you won&apos;t be charged again.
        </p>
      ) : null}

      <label htmlFor="delete-account-confirmation" className="mt-5 block text-sm text-slate-700">
        Type <span className="font-mono font-semibold text-slate-900">{DELETE_ACCOUNT_CONFIRMATION}</span>{" "}
        to confirm.
      </label>
      <Input
        ref={inputRef}
        id="delete-account-confirmation"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        disabled={deleting}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={offTrack || undefined}
        aria-describedby={offTrack ? "delete-account-hint" : undefined}
        className={cn("mt-2 font-mono", offTrack && "border-rose-300 focus-visible:ring-rose-400")}
      />
      {offTrack ? (
        <p id="delete-account-hint" className="mt-1.5 text-xs text-rose-600">
          Type {DELETE_ACCOUNT_CONFIRMATION} exactly, in lowercase.
        </p>
      ) : null}

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          className="h-11 rounded-md sm:h-10"
          disabled={deleting}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="destructive"
          className="h-11 rounded-md sm:h-10"
          disabled={!confirmed || deleting}
        >
          {deleting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Trash2Icon className="mr-2 h-4 w-4" />
          )}
          {deleting ? "Deleting…" : "Delete account"}
        </Button>
      </div>
    </form>
  );
};
