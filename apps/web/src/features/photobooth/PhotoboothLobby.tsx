"use client";

import { ArrowLeft, Camera, Ticket } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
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
      <Link href="/" className={`${button.ghost} -ml-2 self-start`}>
        <ArrowLeft className="size-4" /> All activities
      </Link>

      <div className="mt-8 grid flex-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <div>
          <header className="mb-8 text-center md:text-left">
            <h1 className="font-hand text-7xl font-bold sm:text-8xl">Photobooth</h1>
            <p className="mt-3 text-ink-soft">
              Four shots, both of you in every frame, wherever you are.
            </p>
          </header>

          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <RejoinCard />
            <ChoiceCard
              accent="pink"
              icon={<Camera className="size-6" />}
              title="Create"
              description="Get a code to send your person."
              onClick={() => open("create")}
            />
            <ChoiceCard
              accent="blue"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Got a code? Hop in."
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
    hover:
      "hover:shadow-[7px_7px_0_0_var(--color-pink)] focus-visible:shadow-[7px_7px_0_0_var(--color-pink)]",
  },
  blue: {
    tile: "bg-blue-tint text-blue-ink",
    hover:
      "hover:shadow-[7px_7px_0_0_var(--color-blue)] focus-visible:shadow-[7px_7px_0_0_var(--color-blue)]",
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
      className={`group flex items-center gap-4 rounded-md border-[1.5px] border-ink bg-paper px-5 py-5 text-left shadow-[4px_4px_0_0_var(--color-ink)] transition duration-150 outline-none hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:-translate-x-0.5 focus-visible:-translate-y-0.5 ${accent.hover}`}
    >
      <span
        aria-hidden
        className={`grid size-12 shrink-0 place-items-center rounded-md border-[1.5px] border-ink ${accent.tile}`}
      >
        {props.icon}
      </span>
      <span className="flex flex-1 flex-col gap-1">
        <span className="font-hand text-3xl leading-none font-bold">{props.title}</span>
        <span className="text-sm text-ink-soft">{props.description}</span>
      </span>
      <span aria-hidden className="text-xl transition group-hover:translate-x-1">
        →
      </span>
    </button>
  );
}
