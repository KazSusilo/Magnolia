/** Shared "ink on graph paper" styles for buttons and inputs. */

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-md border-[1.5px] border-ink font-semibold transition duration-150 " +
  "hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue " +
  "disabled:pointer-events-none disabled:opacity-40";

export const button = {
  primary: `${buttonBase} bg-ink px-5 py-2.5 text-sm text-paper shadow-[3px_3px_0_0_var(--color-pink)] hover:shadow-[5px_5px_0_0_var(--color-pink)] active:shadow-[2px_2px_0_0_var(--color-pink)]`,
  secondary: `${buttonBase} bg-paper px-4 py-2 text-sm text-ink shadow-[3px_3px_0_0_var(--color-ink)] hover:shadow-[4px_4px_0_0_var(--color-ink)] active:shadow-[1px_1px_0_0_var(--color-ink)]`,
  ghost:
    "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-blue",
} as const;

/** text-base (16px) on inputs stops iOS Safari from zooming in when the field is focused. */
export const input =
  "w-full rounded-md border-[1.5px] border-ink bg-paper px-3 py-2.5 text-base text-ink outline-none transition " +
  "placeholder:text-ink-soft/60 focus:shadow-[3px_3px_0_0_var(--color-blue)] aria-[invalid=true]:border-pink-ink";

export const label = "block text-sm font-semibold";
export const hint = "mt-1.5 text-xs text-ink-soft";
