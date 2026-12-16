"use client";

import { track } from "@/lib/analytics";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button } from "@/components/ui/styles";
import { createRoom, problemMessage } from "@/features/rooms/api";
import { saveSeatKey } from "@/features/rooms/storage";
import { Turnstile } from "@/features/rooms/Turnstile";
import { saveDisplayName, useDisplayName } from "./displayName";
import { NameField } from "./NameField";
import { roomPath } from "@/features/rooms/roomLinks";

interface Props {
  /** #58 P13: picked for you in the room's lobby (the activity's page you created it from). */
  activity?: string;
  open: boolean;
  onClose: () => void;
}

export function CreateBoothDialog({ open, onClose, activity }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create a room"
      description="Get a code to send to your partner"
    >
      <CreateForm activity={activity} />
    </Dialog>
  );
}

function CreateForm({ activity }: { activity?: string }) {
  const router = useRouter();
  const remembered = useDisplayName();
  const [name, setName] = useState<string | null>(null); // null = untouched, show the remembered name
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!token || busy) return;
        setBusy(true);
        setError(null);
        saveDisplayName(name ?? remembered);
        const result = await createRoom(token);
        if (result.ok) {
          saveSeatKey(result.code, result.seatKey);
          // #52 P4: the start of every date.
          track("booth_created", { booth: result.boothId });
          // The activity you came from is picked for you as you arrive (then your partner joins on it).
          try {
            if (activity) sessionStorage.setItem(`magnolia:start:${result.code}`, activity);
          } catch {
            // (Storage blocked: the room still opens, on the lobby's own default: review M2.)
          }
          router.push(roomPath(result.code));
          return;
        }
        setBusy(false);
        setError(problemMessage(result));
        setToken(null);
        setResetSignal((n) => n + 1); // the token was used up: get a fresh one for the next try
      }}
    >
      <NameField
        value={name ?? remembered}
        onChange={setName}
        autoFocus
        example="e.g. Noah"
        note={
          !token && !busy ? <span id="create-wait">Checking you&apos;re a person…</span> : undefined
        }
      />
      <Turnstile action="create" onToken={setToken} resetSignal={resetSignal} />
      {error && (
        <p role="alert" className="text-sm font-medium text-pink-ink">
          {error}
        </p>
      )}
      <button
        type="submit"
        className={`${button.primary} w-full`}
        disabled={!token || busy}
        aria-describedby={!token ? "create-wait" : undefined}
      >
        {busy ? "Creating…" : "Create"}
      </button>
    </form>
  );
}
