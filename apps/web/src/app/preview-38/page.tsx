// THROWAWAY PREVIEW (exp/quality-label): never merged. The real #38 components in every state, for review.
"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { CallState } from "@/features/call/call";
import { PartnerTile, SelfTile } from "@/features/call/CallTiles";
import type { SizeLabelText } from "@/features/call/quality";
import type { Placed } from "@/features/call/signal";

const BLUE = { colour: "#2f62d6", ink: "#1e4bb0", tint: "#e0e9fc" };

/** A pretend "partner video": a soft person shape drawn on a canvas, sent as a real video stream. */
function usePretendVideo(): MediaStream | null {
  const [stream, setStream] = useState<MediaStream | null>(null);
  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = 1280;
    c.height = 720;
    const g = c.getContext("2d")!;
    let f = 0;
    const draw = () => {
      const bg = g.createLinearGradient(0, 0, 1280, 720);
      bg.addColorStop(0, "#8a95a8");
      bg.addColorStop(1, "#4a5366");
      g.fillStyle = bg;
      g.fillRect(0, 0, 1280, 720);
      g.fillStyle = "#3d4a66";
      g.beginPath();
      g.ellipse(640, 760, 330, 300, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#e9b99a";
      g.beginPath();
      g.arc(640, 300 + Math.sin(f / 20) * 4, 120, 0, Math.PI * 2);
      g.fill();
      f++;
    };
    draw();
    const id = setInterval(draw, 33);
    setStream(c.captureStream(30));
    return () => clearInterval(id);
  }, []);
  return stream;
}

function Case({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <figure className="w-[26rem]">
      <div className="rounded-3xl bg-background p-4">{children}</div>
      <figcaption className="mt-2 text-sm font-bold text-foreground">{title}</figcaption>
      <p className="text-xs text-muted-foreground">{note}</p>
    </figure>
  );
}

function Tile({
  remote,
  link = "connected",
  sizeLabel = null,
  signal = null,
  step = "lobby",
  testId,
}: {
  remote: MediaStream | null;
  link?: CallState["link"];
  sizeLabel?: SizeLabelText | null;
  signal?: Placed | null;
  step?: "lobby" | "shoot";
  testId: string;
}) {
  const call: CallState = {
    local: remote,
    starting: false,
    problem: null,
    camera: true,
    mic: false,
    hasMic: true,
    audio: null,
    remote,
    partnerMedia: { camera: true, mic: true, hasMic: true },
    link,
    photoChannel: null,
    notice: null,
  };
  return (
    <div data-case={testId}>
      <PartnerTile
        call={call}
        controller={null}
        accent="blue"
        palette={BLUE}
        partnerName="Sienna"
        present
        offset={step === "lobby" ? 0 : null}
        signal={signal}
        sizeLabel={sizeLabel}
        step={step}
      />
    </div>
  );
}

/** Remounted every 3.5 s, so the Shoot note (open 4 s, once per tile) shows again whenever you look. */
function useReplay() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((x) => x + 1), 3500);
    return () => clearInterval(id);
  }, []);
  return n;
}

function Sheet({ dark }: { dark: boolean }) {
  const v = usePretendVideo();
  const replay = useReplay();
  return (
    <section data-sheet={dark ? "dark" : "light"} className={`${dark ? "dark" : ""} p-6`}>
      <div className="rounded-3xl bg-background p-6">
        <h2 className="mb-4 text-xl font-extrabold text-foreground">
          #38 as built: your partner&apos;s video ({dark ? "dark" : "light"} mode)
        </h2>
        <div className="flex flex-wrap gap-6">
          <Case title="1. Stepped up" note="Their picture reached 1080p: shown for 3 s, then gone.">
            <Tile remote={v} sizeLabel="1080p" testId="up" />
          </Case>
          <Case title="2. Stepped down" note="Their upload got slow: back to 720p, shown for 3 s.">
            <Tile remote={v} sizeLabel="720p" testId="down" />
          </Case>
          <Case
            title="3. Weak picture (lobby), note open"
            note="The #36 bars on the tag; tap or hover for the note (unchanged by #38)."
          >
            <Tile remote={v} signal={{ bars: 1, whose: "partner" }} testId="weak" />
          </Case>
          <Case
            title="4. Shoot: the note opens by itself"
            note="The label gives way to the note at the top (it says the same thing)."
          >
            <Tile
              key={replay}
              remote={v}
              sizeLabel="720p"
              signal={{ bars: 2, whose: "partner" }}
              step="shoot"
              testId="shoot"
            />
          </Case>
          <Case
            title="5. Couldn't connect video"
            note="A network that blocks video (offices, schools): the new wording."
          >
            <Tile remote={null} link="failed" testId="failed" />
          </Case>
          <Case title="6. Normal" note="Most of the time: nothing extra on the video.">
            <Tile remote={v} testId="normal" />
          </Case>
          <Case
            title="7. Your own video, lobby, your upload weak (fixed)"
            note="Your bars now sit beside your tag (which opens your menu), not inside it."
          >
            <div data-case="self">
              <SelfTile
                call={{
                  local: v,
                  starting: false,
                  problem: null,
                  camera: true,
                  mic: false,
                  hasMic: true,
                  audio: null,
                  remote: null,
                  partnerMedia: null,
                  link: "connected",
                  photoChannel: null,
                  notice: null,
                }}
                controller={null}
                accent="pink"
                palette={{ colour: "#e8579c", ink: "#b3264f", tint: "#ffe3ee" }}
                label="Noah"
                menu={{
                  name: "Noah",
                  onRename: () => {},
                  colour: "pink",
                  partnerColour: "blue",
                  partnerName: "Sienna",
                  onColour: () => {},
                  showTime: false,
                  onShowTime: () => {},
                }}
                signal={{ bars: 1, whose: "you" }}
                step="lobby"
              />
            </div>
          </Case>
        </div>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <main>
      <Sheet dark={false} />
      <Sheet dark />
    </main>
  );
}
