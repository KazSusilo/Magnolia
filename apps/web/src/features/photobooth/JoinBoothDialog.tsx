"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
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

interface Props {
  open: boolean;
  onClose: () => void;
}

export function JoinBoothDialog({ open, onClose }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Join a booth"
      description="Enter the code your partner sent you."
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
  const codeBox = useRef<HTMLInputElement>(null);

  // Your remembered name arrives a moment after the page first draws (it lives in this browser's storage), by
  // which time focus is on the empty name field. Once it's there, and you haven't started typing, move to the code.
  useEffect(() => {
    if (!remembered || name !== null) return;
    const active = document.activeElement;
    // (The attribute, not `.autocomplete`: Firefox reports that as "" for "nickname".)
    if (active instanceof HTMLInputElement && active.getAttribute("autocomplete") === "nickname") {
      codeBox.current?.focus();
    }
  }, [remembered, name]);

  // Bad characters are pointed out straight away; "too short" only after they try to join.
  const liveProblem = codeProblem(code) === "bad-characters" ? "bad-characters" : null;
  const problem = liveProblem ?? shownProblem;
  const message = problem ? CODE_PROBLEM_MESSAGES[problem] : serverMessage;

  async function tryJoin(turnstileToken?: string) {
    setBusy(true);
    setServerMessage(null);
    saveDisplayName(name ?? remembered);
    const result = await checkRoom(code, turnstileToken);
    if (result.ok) {
      router.push(`/photobooth/${code}`);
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
      <NameField value={name ?? remembered} onChange={setName} autoFocus={!remembered} />
      <div>
        <label htmlFor={codeId} className={label}>
          Booth code
        </label>
        <input
          ref={codeBox}
          id={codeId}
          className={`${input} mt-1.5 text-center font-mono text-2xl tracking-[0.3em] uppercase`}
          value={displayCodeInput(code)}
          onChange={(event) => {
            setCode(cleanCodeInput(event.target.value));
            setShownProblem(null);
            setServerMessage(null);
          }}
          placeholder="ABC-DEF"
          data-autofocus={remembered ? "" : undefined}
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
          {message ?? "6 letters and numbers. Dashes optional."}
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
        {busy ? "Checking…" : "Join booth"}
      </button>
    </form>
  );
}
