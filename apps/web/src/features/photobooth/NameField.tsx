"use client";

import { useId } from "react";
import { hint, input, label } from "@/components/ui/styles";
import { MAX_NAME_LENGTH } from "./displayName";

interface NameFieldProps {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}

export function NameField({ value, onChange, autoFocus }: NameFieldProps) {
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
        placeholder="e.g. Alex"
        autoComplete="nickname"
        // (Focused by the pop-up once it's open: see Dialog.)
        data-autofocus={autoFocus ? "" : undefined}
        aria-describedby={hintId}
      />
      <p id={hintId} className={hint}>
        Shown to your partner. Remembered on this device only.
      </p>
    </div>
  );
}
