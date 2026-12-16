"use client";

// MOCKUP (exp/card-streak-mockups): logo ideas, each as a mark, with the wordmark, tiny (a browser tab) and as a card
// back's centre.
import { MARKS, MarkSvg } from "@/features/brand/marks";
import { ThemeToggle } from "@/features/theme/theme";
import { panel } from "@/components/ui/styles";

export default function LogosPage() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 pb-40">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-black">Logo ideas: a lily (or a magnolia), some as an M</h1>
        <ThemeToggle />
      </div>
      <p className="mt-2 text-ink-soft">
        Each idea: outline and filled, with the wordmark, at a browser tab&apos;s size, and as the card back&apos;s centre.
      </p>
      <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {MARKS.map((m) => (
          <section key={m.id} className={`${panel} flex flex-col gap-4 p-5`}>
            <h2 className="text-lg font-black">{m.name}</h2>
            <div className="flex items-center justify-around">
              <MarkSvg id={m.id} filled={false} className="size-24 text-foreground" />
              <MarkSvg id={m.id} className="size-24 text-foreground" />
            </div>
            {/* With the wordmark (the logo's handwriting). */}
            <div className="flex items-center justify-center gap-1">
              <MarkSvg id={m.id} className="size-12 text-foreground" />
              <span className="font-hand text-[42px] leading-none font-bold">Magnolia</span>
            </div>
            <div className="flex items-end justify-around">
              {/* A browser tab: 32 and 16 px. */}
              <div className="flex items-center gap-2 rounded-t-lg bg-secondary px-3 py-1.5 text-xs font-bold">
                <MarkSvg id={m.id} className="size-4 text-foreground" /> Magnolia
              </div>
              <MarkSvg id={m.id} className="size-8 text-foreground" />
              {/* The card back. */}
              <div
                className="grid aspect-[5/7] w-16 place-items-center rounded-[10%/7%] bg-primary shadow-[inset_0_0_0_3px_var(--primary-edge)]"
                style={{ backgroundImage: "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.28) 0 6px, transparent 6px 12px)" }}
              >
                <span className="grid aspect-square w-[70%] place-items-center rounded-full bg-primary">
                  <MarkSvg id={m.id} className="w-[86%] text-[#2a2340]" />
                </span>
              </div>
            </div>
            <p className="text-sm text-ink-soft">{m.about}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
