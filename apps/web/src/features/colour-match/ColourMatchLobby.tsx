"use client";

import { ArrowLeft, Palette, Ticket } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef } from "react";
import { ThemeToggle } from "@/features/theme/theme";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { JoinBoothDialog } from "@/features/photobooth/JoinBoothDialog";
import { RejoinCard } from "@/features/photobooth/RejoinCard";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { RoundPicture } from "./RoundPicture";

type Action = "create" | "join";

/**
 * #58 P12: Colour Match's own page, like the Photobooth's: Create / Join, the owner's tagline and the round picture.
 * A room made here starts with Colour Match picked for you both (P13). The open pop-up lives in the URL (?action=),
 * as on the Photobooth's page, so Back closes it.
 */
export function ColourMatchLobby() {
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
    if (!action) return;
    if (openedHere.current) {
      openedHere.current = false;
      router.back();
    } else {
      router.replace(pathname, { scroll: false });
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-10 sm:py-14">
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> All activities
        </Link>
        <ThemeToggle />
      </div>

      <div className="mt-8 grid flex-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <div>
          <header className="mb-8 text-center md:text-left">
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl">Colour Match</h1>
            <p className="mt-3 text-ink-soft">
              Remember the hue, mix it anew, see who&apos;s closer of you two
            </p>
          </header>
          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <RejoinCard />
            <ChoiceCard
              accent="blue"
              icon={<Palette className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => open("create")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => open("join")}
            />
          </div>
        </div>
        <RoundPicture />
      </div>

      <CreateBoothDialog open={action === "create"} onClose={close} activity="colour-match" />
      <JoinBoothDialog open={action === "join"} onClose={close} />
    </div>
  );
}
