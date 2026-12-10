"use client";

import { useId, type ReactNode } from "react";
import { hint, input, label } from "@/components/ui/styles";
import { MAX_NAME_LENGTH } from "./displayName";

interface NameFieldProps {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  /** The grey example in the empty box (#32 P5, P6). */
  example: string;
  /** Shown under the box instead of a help line, e.g. the bot check (#32 P5). */
  note?: ReactNode;
}

export function NameField({ value, onChange, autoFocus, example, note }: NameFieldProps) {
  const id = useId();
  const hintId = useId();
  return (
    <div>
      <label htmlFor={id} className={label}>
        Your name <span className="font-normal text-ink-soft">(optional)</span>
      </label>
      <input
        id={id}
        className={`${input} mt-1.5`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={MAX_NAME_LENGTH}
        placeholder={example}
        autoComplete="nickname"
        // (Focused by the pop-up once it's open: see Dialog.)
        data-autofocus={autoFocus ? "" : undefined}
        aria-describedby={note ? hintId : undefined}
      />
      {note && (
        <p id={hintId} className={hint}>
          {note}
        </p>
      )}
    </div>
  );
}
