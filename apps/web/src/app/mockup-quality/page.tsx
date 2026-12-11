// THROWAWAY MOCKUP (exp/quality-label): never merged. The "1080p" / "720p" label options for #38.
"use client";
import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowUp, Info, Sun } from "lucide-react";

const video: CSSProperties = {
  background:
    "radial-gradient(circle at 50% 42%, #e9b99a 0 16%, transparent 16.5%), radial-gradient(ellipse at 50% 100%, #3d4a66 0 38%, transparent 38.5%), linear-gradient(160deg, #8a95a8, #4a5366)",
};

type Look = "glass" | "tag" | "text";

function Label({ look, res }: { look: Look; res: "1080p" | "720p" }) {
  const up = res === "1080p";
  if (look === "glass")
    return (
      <span className="inline-flex h-9 items-center rounded-full bg-black/60 px-3 text-xs font-bold text-white tabular-nums backdrop-blur-md">
        {res}
      </span>
    );
  if (look === "tag") {
    const Icon = up ? ArrowUp : ArrowDown;
    return (
      <span className="inline-flex h-9 items-center gap-1 rounded-full bg-on-video px-3 text-xs font-extrabold text-on-video-foreground tabular-nums">
        <Icon aria-hidden className="size-3.5" />
        {res}
      </span>
    );
  }
  return (
    <span
      className="text-sm font-extrabold text-white tabular-nums"
      style={{ textShadow: "0 1px 3px rgb(0 0 0 / 0.6)" }}
    >
      {res}
    </span>
  );
}

function Tile({
  look,
  res,
  shoot,
  dark,
}: {
  look: Look;
  res: "1080p" | "720p";
  shoot?: boolean;
  dark?: boolean;
}) {
  return (
    <div className={dark ? "dark" : ""}>
      <div className="rounded-3xl bg-background p-4">
        <div
          className="halo relative grid aspect-[4/3] w-[22rem] place-items-center rounded-[22px]"
          style={{ "--person-color": "#e8579c" } as CSSProperties}
        >
          <div className="absolute inset-0 overflow-hidden rounded-[20px]" style={video} />
          {!shoot && (
            <span className="absolute top-2.5 right-2.5 z-10 inline-flex h-9 items-center gap-1.5 rounded-full bg-black/60 px-3 text-xs font-bold text-white tabular-nums backdrop-blur-md">
              <Sun aria-hidden className="size-3.5 opacity-80" />
              3:42 pm
            </span>
          )}
          <div className="absolute top-2.5 left-2.5 z-20 flex flex-col items-start gap-1.5">
            {shoot && (
              <span className="inline-flex items-center gap-1.5 rounded-2xl bg-on-video px-3 py-2 text-xs font-bold text-on-video-foreground shadow">
                <Info aria-hidden className="size-3.5" />
                Sienna&apos;s connection is okay, photos aren&apos;t affected
              </span>
            )}
            <Label look={look} res={res} />
          </div>
          {shoot && (
            <span className="relative z-10 text-8xl font-black text-white drop-shadow">2</span>
          )}
          <div className="absolute bottom-2.5 left-2.5 z-10">
            <span className="inline-flex h-9 items-center gap-2 rounded-full bg-on-video px-3.5 text-sm font-extrabold text-on-video-foreground">
              <span className="size-2.5 rounded-full" style={{ background: "#e8579c" }} />
              Sienna
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Option({ look, title, note }: { look: Look; title: string; note: ReactNode }) {
  return (
    <section className="bg-white p-6">
      <h2 className="mb-1 text-lg font-extrabold text-[#2a2340]">{title}</h2>
      <p className="mb-4 max-w-[70rem] text-sm text-[#5b5470]">{note}</p>
      <div className="flex gap-4">
        <div>
          <Tile look={look} res="1080p" />
          <p className="mt-1 text-center text-xs text-[#5b5470]">Lobby, stepped up (light)</p>
        </div>
        <div>
          <Tile look={look} res="720p" dark />
          <p className="mt-1 text-center text-xs text-[#5b5470]">Lobby, stepped down (dark)</p>
        </div>
        <div>
          <Tile look={look} res="1080p" shoot />
          <p className="mt-1 text-center text-xs text-[#5b5470]">
            Shoot, with the connection note open
          </p>
        </div>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <main className="bg-white">
      <Option
        look="glass"
        title="A. Glass pill (matches the local time pill)"
        note="Same dark glass as the local time on the other corner: the two read as one family of video info."
      />
      <Option
        look="tag"
        title="B. White pill with an arrow (matches the name tag)"
        note="Same white as the name tag; the arrow says which way it changed (up to 1080p, down to 720p)."
      />
      <Option
        look="text"
        title="C. Just the text (no pill)"
        note="The lightest: white text with a soft shadow. Can be hard to read on a bright picture."
      />
    </main>
  );
}
