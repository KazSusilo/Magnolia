/**
 * Shared button and input styles (#30, "Fusion"): rounded pills that sink when pressed (P3), the yellow main button,
 * lilac secondary ones. Colours are tokens only (P1), so dark mode just works.
 */

const buttonBase =
  "press inline-flex items-center justify-center gap-2 rounded-full font-extrabold " +
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background " +
  "disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none";

export const button = {
  primary: `${buttonBase} press-primary bg-primary px-6 py-3 text-base text-primary-foreground`,
  secondary: `${buttonBase} bg-secondary px-5 py-2.5 text-sm text-secondary-foreground`,
  ghost:
    "inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-bold text-muted-foreground transition hover:bg-secondary hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
} as const;

/** text-base (16px) on inputs stops iOS Safari from zooming in when the field is focused. */
export const input =
  "w-full rounded-2xl border-2 border-input bg-card px-4 py-2.5 text-base text-foreground outline-none transition " +
  "placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 aria-[invalid=true]:border-destructive";

export const label = "block text-sm font-bold";
export const hint = "mt-1.5 text-xs text-muted-foreground";

/** A panel: a white (or dark) rounded card with a lilac outline and lip. */
export const panel =
  "rounded-[28px] bg-card text-card-foreground shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]";
