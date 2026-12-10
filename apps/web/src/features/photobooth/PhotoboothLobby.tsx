"use client";

import { ArrowLeft, Camera, Ticket } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { CreateBoothDialog } from "./CreateBoothDialog";
import { JoinBoothDialog } from "./JoinBoothDialog";
import { RejoinCard } from "./RejoinCard";
import { StripPreview } from "./SampleStrip";

type Action = "create" | "join";

/**
 * The /photobooth lobby. The open pop-up lives in the URL (?action=create / ?action=join), so the
 * browser Back button closes it instead of leaving the page, and the pop-ups can be linked to directly.
 */
export function PhotoboothLobby() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const param = searchParams.get("action");
  const action: Action | null = param === "create" || param === "join" ? param : null;
  const openedHere = useRef(false);

  const open = (next: Action) => {
    openedHere.current = true;
    router.push(`${pathname}?action=${next}`, { scroll: false });
  };

  const close = () => {
    if (!action) return; // already closed (the native dialog also fires "close" after we close it)
    if (openedHere.current) {
      openedHere.current = false;
      router.back(); // undo the history entry we added, so Back doesn't reopen it
    } else {
      router.replace(pathname, { scroll: false });
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-10 sm:py-14">
      <div className="flex items-center justify-between">
        <Link
          href="/"
          // (A quiet link: darker on hover, no shape around it; #32 round 4.)
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> All activities
        </Link>
        <ThemeToggle />
      </div>

      <div className="mt-8 grid flex-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <div>
          <header className="mb-8 text-center md:text-left">
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl">Photobooth</h1>
            <p className="mt-3 text-ink-soft">
              Photo strip, photo card, never let this moment slip, never be apart
            </p>
          </header>

          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <RejoinCard />
            <ChoiceCard
              accent="pink"
              icon={<Camera className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => open("create")}
            />
            <ChoiceCard
              accent="blue"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => open("join")}
            />
          </div>
        </div>

        <StripPreview />
      </div>

      <CreateBoothDialog open={action === "create"} onClose={close} />
      <JoinBoothDialog open={action === "join"} onClose={close} />
    </div>
  );
}

const ACCENTS = {
  pink: {
    tile: "bg-pink-tint text-pink-ink",
    hover: "hover:shadow-[0_0_0_2px_var(--color-pink),0_5px_0_var(--edge)]",
  },
  blue: {
    tile: "bg-blue-tint text-blue-ink",
    hover: "hover:shadow-[0_0_0_2px_var(--color-blue),0_5px_0_var(--edge)]",
  },
} as const;

function ChoiceCard(props: {
  accent: keyof typeof ACCENTS;
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  const accent = ACCENTS[props.accent];
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`group flex items-center gap-4 rounded-[28px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] px-5 py-5 text-left transition duration-150 outline-none hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring ${accent.hover} motion-safe:active:scale-[0.98] motion-reduce:active:brightness-95`}
    >
      <span
        aria-hidden
        className={`grid size-12 shrink-0 place-items-center rounded-2xl ${accent.tile}`}
      >
        {props.icon}
      </span>
      <span className="flex flex-1 flex-col gap-1">
        <span className="text-xl leading-tight font-black">{props.title}</span>
        <span className="text-sm text-ink-soft">{props.description}</span>
      </span>
      <span aria-hidden className="text-xl transition group-hover:translate-x-1">
        →
      </span>
    </button>
  );
}
