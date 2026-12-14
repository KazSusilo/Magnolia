"use client";

import { noteArrivedByCode } from "@/features/rooms/roomStats";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button, hint, input, label } from "@/components/ui/styles";
import { checkRoom, problemMessage } from "@/features/rooms/api";
import { Turnstile } from "@/features/rooms/Turnstile";
import {
  CODE_PROBLEM_MESSAGES,
  cleanCodeInput,
  codeProblem,
  displayCodeInput,
  type CodeProblem,
} from "./codeInput";
import { saveDisplayName, useDisplayName } from "./displayName";
import { NameField } from "./NameField";
import { roomPath } from "@/features/rooms/roomLinks";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function JoinBoothDialog({ open, onClose }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Join a room"
      description="Enter the code your partner sent you"
    >
      <JoinForm />
    </Dialog>
  );
}

function JoinForm() {
  const router = useRouter();
  const remembered = useDisplayName();
  const [name, setName] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [shownProblem, setShownProblem] = useState<CodeProblem>(null);
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [needsHumanCheck, setNeedsHumanCheck] = useState(false);
  const [busy, setBusy] = useState(false);
  const codeId = useId();
  const messageId = useId();

  // Bad characters are pointed out straight away; "too short" only after they try to join.
  // (#32 round 4: nothing while you type, so the hint never says which characters codes leave out.)
  const problem = shownProblem;
  const message = problem ? CODE_PROBLEM_MESSAGES[problem] : serverMessage;

  async function tryJoin(turnstileToken?: string) {
    setBusy(true);
    setServerMessage(null);
    saveDisplayName(name ?? remembered);
    const result = await checkRoom(code, turnstileToken);
    if (result.ok) {
      noteArrivedByCode(); // #52 P4: arrived by typing the code
      router.push(roomPath(code));
      return;
    }
    setBusy(false);
    setNeedsHumanCheck(result.problem === "challenge-required");
    setServerMessage(problemMessage(result));
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const found = codeProblem(code);
        if (found) {
          setShownProblem(found);
          return;
        }
        void tryJoin();
      }}
    >
      {/* Focus the name if we don't know it yet, otherwise go straight to the code. */}
      <NameField value={name ?? remembered} onChange={setName} example="e.g. Sienna" />
      <div>
        <label htmlFor={codeId} className={label}>
          Room code
        </label>
        <input
          id={codeId}
          className={`${input} mt-1.5 text-center font-mono text-2xl tracking-[0.3em] uppercase`}
          value={displayCodeInput(code)}
          onChange={(event) => {
            setCode(cleanCodeInput(event.target.value));
            setShownProblem(null);
            setServerMessage(null);
          }}
          placeholder="ABC-DEF"
          // The code is the one thing you must type, so focus starts here (the name above is optional).
          data-autofocus=""
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          maxLength={7}
          aria-invalid={message ? true : undefined}
          aria-describedby={messageId}
        />
        <p
          id={messageId}
          aria-live="polite"
          className={message ? `${hint} font-medium text-pink-ink` : hint}
        >
          {message ?? "6 characters"}
        </p>
      </div>
      {needsHumanCheck && (
        <Turnstile
          action="join"
          onToken={(token) => {
            if (token) void tryJoin(token);
          }}
        />
      )}
      <button type="submit" className={`${button.primary} w-full`} disabled={busy}>
        {busy ? "Checking…" : "Join"}
      </button>
    </form>
  );
}
