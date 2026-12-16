"use client";

// MOCKUP (exp/card-streak-mockups), round 4: lily logo ideas. Each: filled and as lines, in the glass bar beside
// the wordmark, as a browser tab's icon, and as the card back's centre.
import { MARKS, MarkSvg } from "@/features/brand/marks";
import { ThemeToggle } from "@/features/theme/theme";
import { panel } from "@/components/ui/styles";

function Bar({ id }: { id: string }) {
  return (
    <div className="glass-bar flex items-center gap-1.5 rounded-[22px] px-3 py-2">
      <MarkSvg id={id} className="size-9 text-foreground" />
      <span className="pt-0.5 pb-1 font-hand text-[30px] leading-none font-bold">Magnolia</span>
    </div>
  );
}

export default function LogosPage() {
  const all = [...MARKS.map((m) => ({ id: m.id, name: m.name, about: m.about })), { id: "plain-m", name: "Plain M (for now)", about: "The logo's handwritten M on its own, until a lily is chosen" }];
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 pb-40">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-black">Logo ideas: a simple, clean lily</h1>
        <ThemeToggle />
      </div>
      <p className="mt-2 text-ink-soft">
        Each: in colour and as lines, in the glass bar beside the name, as a browser tab&apos;s icon, and on a card back.
      </p>
      <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {all.map((m) => (
          <section key={m.id} className={`${panel} flex flex-col gap-4 p-5`}>
            <h2 className="text-lg font-black">{m.name}</h2>
            <div className="flex items-center justify-around">
              <MarkSvg id={m.id} className="size-24 text-[56px] text-foreground" />
              <MarkSvg id={m.id} filled={false} className="size-24 text-[56px] text-foreground" />
            </div>
            <Bar id={m.id} />
            <div className="flex items-end justify-around">
              <div className="flex items-center gap-2 rounded-t-lg bg-secondary px-3 py-1.5 text-xs font-bold">
                <MarkSvg id={m.id} className="size-4 text-[13px] text-foreground" /> Magnolia
              </div>
              <div className="flex items-center gap-2 rounded-t-lg bg-[#1c1830] px-3 py-1.5 text-xs font-bold text-white">
                <MarkSvg id={m.id} className="size-4 text-[13px] text-white" /> Magnolia
              </div>
              <div
                className="grid aspect-[5/7] w-16 place-items-center rounded-[10%/7%] bg-primary shadow-[inset_0_0_0_3px_var(--primary-edge)]"
                style={{ backgroundImage: "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.28) 0 6px, transparent 6px 12px)" }}
              >
                <span className="grid aspect-square w-[72%] place-items-center rounded-full bg-primary">
                  <MarkSvg id={m.id} className="w-[88%] text-[26px] text-[#2a2340]" />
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
