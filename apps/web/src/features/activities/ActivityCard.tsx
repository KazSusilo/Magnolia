"use client";

import Link from "next/link";
import type { Accent, Activity } from "./activities";
import { choiceText, useMockup } from "@/features/mockup/mockup";

// Full class names (not built from strings) so Tailwind can find them.
const ACCENT_STYLES: Record<Accent, { tile: string; hoverShadow: string; cta: string }> = {
  pink: {
    tile: "bg-pink-tint text-pink-ink",
    hoverShadow: "hover:shadow-[0_0_0_2px_var(--color-pink),0_5px_0_var(--edge)]",
    cta: "text-pink-ink",
  },
  blue: {
    tile: "bg-blue-tint text-blue-ink",
    hoverShadow: "hover:shadow-[0_0_0_2px_var(--color-blue),0_5px_0_var(--edge)]",
    cta: "text-blue-ink",
  },
};

export function ActivityCard({ activity }: { activity: Activity }) {
  const { icon: Icon, accent, status, href } = activity;
  // MOCKUP: Card Streak's name and line come from the panel.
  const mockName = useMockup("name");
  const mockLine = choiceText("tile", useMockup("tile"));
  const name = activity.id === "card-streak" ? mockName : activity.name;
  const description = activity.id === "card-streak" ? mockLine : activity.description;
  const styles = ACCENT_STYLES[accent];

  const body = (
    <>
      <span aria-hidden className={`grid size-12 place-items-center rounded-2xl ${styles.tile}`}>
        <Icon className="size-6" strokeWidth={2} />
      </span>
      <span className="text-xl leading-tight font-black">{name}</span>
      <span className="text-sm leading-snug text-ink-soft">{description}</span>
    </>
  );

  if (status === "coming-soon") {
    return (
      <div
        aria-disabled="true"
        className="relative flex h-full flex-col gap-3 rounded-[28px] bg-muted p-5 opacity-80"
      >
        <span className="absolute -top-3 right-4 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold text-secondary-foreground shadow-[0_2px_0_var(--edge)]">
          Coming soon
        </span>
        {body}
      </div>
    );
  }

  return (
    <Link
      href={href}
      className={`group flex h-full flex-col gap-3 rounded-[28px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] p-5 transition duration-150 outline-none hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring ${styles.hoverShadow} motion-safe:active:scale-[0.98] motion-reduce:active:brightness-95`}
    >
      {body}
      <span className={`mt-auto pt-1 text-sm font-extrabold ${styles.cta}`}>
        Start <span className="inline-block transition group-hover:translate-x-1">→</span>
      </span>
    </Link>
  );
}
