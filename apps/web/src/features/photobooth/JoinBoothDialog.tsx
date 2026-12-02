"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button, hint, input, label } from "@/components/ui/styles";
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
  const codeId = useId();
  const messageId = useId();

  // Bad characters are pointed out straight away; "too short" only after they try to join.
  const liveProblem = codeProblem(code) === "bad-characters" ? "bad-characters" : null;
  const problem = liveProblem ?? shownProblem;

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        const found = codeProblem(code);
        if (found) {
          setShownProblem(found);
          return;
        }
        saveDisplayName(name ?? remembered);
        router.push(`/photobooth/${code}`);
      }}
    >
      {/* Focus the name if we don't know it yet, otherwise go straight to the code. */}
      <NameField value={name ?? remembered} onChange={setName} autoFocus={!remembered} />
      <div>
        <label htmlFor={codeId} className={label}>
          Booth code
        </label>
        <input
          id={codeId}
          className={`${input} mt-1.5 text-center font-mono text-2xl tracking-[0.3em] uppercase`}
          value={displayCodeInput(code)}
          onChange={(event) => {
            setCode(cleanCodeInput(event.target.value));
            setShownProblem(null);
          }}
          placeholder="ABC-DEF"
          autoFocus={!!remembered}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          maxLength={7}
          aria-invalid={problem ? true : undefined}
          aria-describedby={messageId}
        />
        <p
          id={messageId}
          aria-live="polite"
          className={problem ? `${hint} font-medium text-pink-ink` : hint}
        >
          {problem ? CODE_PROBLEM_MESSAGES[problem] : "6 letters and numbers. Dashes optional."}
        </p>
      </div>
      <button type="submit" className={`${button.primary} w-full`}>
        Join booth
      </button>
    </form>
  );
}
