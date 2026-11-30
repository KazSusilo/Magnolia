import Link from "next/link";
import type { Accent, Activity } from "./activities";

// Full class names (not built from strings) so Tailwind can find them.
const ACCENT_STYLES: Record<Accent, { tile: string; hoverShadow: string; cta: string }> = {
  pink: {
    tile: "bg-pink-tint text-pink-ink",
    hoverShadow:
      "hover:shadow-[6px_6px_0_0_var(--color-pink)] focus-visible:shadow-[6px_6px_0_0_var(--color-pink)]",
    cta: "text-pink-ink",
  },
  blue: {
    tile: "bg-blue-tint text-blue-ink",
    hoverShadow:
      "hover:shadow-[6px_6px_0_0_var(--color-blue)] focus-visible:shadow-[6px_6px_0_0_var(--color-blue)]",
    cta: "text-blue-ink",
  },
};

export function ActivityCard({ activity }: { activity: Activity }) {
  const { name, description, icon: Icon, accent, status, href } = activity;
  const styles = ACCENT_STYLES[accent];

  const body = (
    <>
      <span
        aria-hidden
        className={`grid size-12 place-items-center rounded-md border-[1.5px] border-ink ${styles.tile}`}
      >
        <Icon className="size-6" strokeWidth={2} />
      </span>
      <span className="font-hand text-3xl leading-none font-bold">{name}</span>
      <span className="text-sm leading-snug text-ink-soft">{description}</span>
    </>
  );

  if (status === "coming-soon") {
    return (
      <div
        aria-disabled="true"
        className="relative flex h-full flex-col gap-3 rounded-md border-[1.5px] border-dashed border-ink/40 bg-paper/70 p-5 opacity-75"
      >
        <span className="absolute -top-3 right-3 rotate-3 rounded-sm border border-ink bg-paper px-2 py-0.5 text-xs font-medium">
          Coming soon
        </span>
        {body}
      </div>
    );
  }

  return (
    <Link
      href={href}
      className={`group flex h-full flex-col gap-3 rounded-md border-[1.5px] border-ink bg-paper p-5 shadow-[4px_4px_0_0_var(--color-ink)] transition duration-150 outline-none hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:-translate-x-0.5 focus-visible:-translate-y-0.5 ${styles.hoverShadow}`}
    >
      {body}
      <span className={`mt-auto pt-1 text-sm font-semibold ${styles.cta}`}>
        Start <span className="inline-block transition group-hover:translate-x-1">→</span>
      </span>
    </Link>
  );
}
