"use client";

import {
  CARD_FRAME,
  FRAMES,
  FRAME_NAMES,
  LAYOUTS,
  cardFileName,
  formatCardDate,
  frameLook,
  localCardDate,
  type BoothState,
  type Frame,
  type LayoutId,
  type Role,
} from "@magnolia/shared";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { button } from "@/components/ui/styles";
import { makeCardInBrowser, saveFileInBrowser, type CardRequest } from "./cardImage";
import { ReadyBox } from "./LayoutStep";
import type { PartnerHas } from "./photoExchange";
import { photoStatus, pickGeometry } from "./PickStep";
import { PhotoPair, type LocalPhoto } from "./ShootStep";

/**
 * Style and the Done screen (#19): the card you picked, in the frame you choose together; both press Done; then
 * each of you downloads your own copy, made in your browser. Laid out like Pick (the card on the right, the
 * cameras on the left), with the frames (Style) or Download (Done) where the shots were.
 */

export interface CardFileDeps {
  /** Draws the card as a JPEG (null if it couldn't). */
  makeCard: (card: CardRequest) => Promise<Blob | null>;
  /** Saves it to your downloads. */
  saveFile: (file: Blob, name: string) => void;
}
const browserFileDeps: CardFileDeps = { makeCard: makeCardInBrowser, saveFile: saveFileInBrowser };

/** The styles, 4 to a row (#19 P1). */
const STYLES_PER_ROW = 4;

/** CSS for a frame's fill: one colour, or top to bottom. */
function fillCss(frame: Frame, colours: BoothState["colours"]): string {
  // Gradient is your two colours, the host's at the top (#20 P15).
  const { fill } = frameLook(frame, colours);
  return fill.length > 1 ? `linear-gradient(to bottom, ${fill.join(", ")})` : fill[0]!;
}

export function StyleStep({
  booth,
  photos,
  you,
  partnerName,
  partnerHas,
  headingRef,
  onFrame,
  onReady,
  onLobby,
  changes,
  cameras,
  alone = false,
  fileDeps = browserFileDeps,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  partnerName: string;
  partnerHas: PartnerHas | null;
  headingRef: Ref<HTMLHeadingElement>;
  onFrame: (frame: Frame) => void;
  onReady: (ready: boolean) => void;
  /** On the Done screen: Back to lobby, or take it back (#25 P2). */
  onLobby: (ready: boolean) => void;
  changes: ReactNode;
  cameras: ReactNode;
  /** Your partner has left (the Done screen stays yours: #19 P11). */
  alone?: boolean;
  fileDeps?: Partial<CardFileDeps>;
}) {
  const done = booth.step === "done";
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const look = CARD_FRAME[booth.layout];
  const frame = frameLook(booth.frame, booth.colours);
  const geo = pickGeometry(booth.layout);
  const cqw = (f: number) => `${(f * 100).toFixed(2)}cqw`;
  // The host's date (#19 P9); until the room has it, your own.
  const date = booth.date ?? localCardDate(new Date());
  const band = useRef<HTMLDivElement>(null);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState(false);
  // Go again appears once you've downloaded (#19 P10).
  const [downloaded, setDownloaded] = useState(false);
  const partner = you === "host" ? "guest" : "host";

  // Download needs every photo on the card here at full quality (#19 P8).
  const sideOf = (p: number) => booth.shoot.photos[p] ?? booth.left;
  const statuses = booth.pick.map((p) =>
    p === null ? null : photoStatus(photos.get(p), p, partnerHas),
  );
  const lost = statuses.some((s) => s?.lost);
  const halves = booth.pick.map((p) => {
    const photo = p === null ? undefined : photos.get(p);
    if (p === null || !photo?.you || !photo.partner || !photo.partnerFull) return null;
    return (sideOf(p) === you ? [photo.you, photo.partner] : [photo.partner, photo.you]) as [
      Blob,
      Blob,
    ];
  });
  // (A lost photo is never here at full quality, so this covers it too; `lost` only picks the message.)
  const ready = halves.every((h) => h !== null);
  // Go again: once you've downloaded, or straight away if the card can't be (you'd be stuck: #19 P10).
  const goAgainShown = downloaded || lost;

  const download = async () => {
    if (!ready || making) return;
    const makeCard = fileDeps.makeCard ?? browserFileDeps.makeCard;
    const saveFile = fileDeps.saveFile ?? browserFileDeps.saveFile;
    setMaking(true);
    setFailed(false);
    try {
      const font = (band.current && getComputedStyle(band.current).fontFamily) || "cursive";
      const dateEl = band.current?.querySelector<HTMLElement>("[data-card-date]");
      const dateFont = (dateEl && getComputedStyle(dateEl).fontFamily) || font;
      const file = await makeCard({
        layout: booth.layout,
        frame: booth.frame,
        date,
        photos: halves as Array<[Blob, Blob]>,
        font,
        dateFont,
        colours: booth.colours,
      });
      if (file) {
        saveFile(file, cardFileName(booth.layout, date));
        setDownloaded(true);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setMaking(false);
    }
  };

  // Under the cameras, filling the rest of the column: Download (Done), or the styles (Style).
  const middle = done ? (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1">
      <button
        type="button"
        className={`${button.primary} h-11 min-w-32 justify-center`}
        disabled={!ready || making}
        onClick={download}
      >
        Download
      </button>
      {/* (All read aloud: #19 review.) */}
      <div
        role="status"
        className="flex min-h-5 flex-col items-center text-center text-sm text-ink-soft"
      >
        <p>
          {lost
            ? "A photo was lost, so this card can't be downloaded"
            : !ready
              ? "Getting your photos…"
              : making
                ? "Making your card…"
                : failed
                  ? "Couldn't make your card. Try again."
                  : ""}
        </p>
        {alone && <p>{partnerName || "Your partner"} left. You can still download your card.</p>}
        {!alone && !goAgainShown && booth.ready[partner] && (
          <p>{partnerLine(partnerName, booth.choice)}</p>
        )}
      </div>
    </div>
  ) : (
    // The styles (#19 P1): small cards previewing your card in each, scrolling up and down.
    <div
      role="group"
      aria-label="Styles"
      className="grid min-h-0 flex-1 content-start gap-2 pr-1 [container-type:inline-size]"
      style={{
        overflowY: "auto",
        gridTemplateColumns: `repeat(${STYLES_PER_ROW}, minmax(0, 1fr))`,
      }}
    >
      {FRAMES.map((f) => {
        const chosen = booth.frame === f;
        const fLook = frameLook(f, booth.colours);
        return (
          <button
            key={f}
            type="button"
            aria-pressed={chosen}
            onClick={() => !chosen && onFrame(f)}
            className={`press flex flex-col items-center gap-1 rounded-2xl px-2 pt-2 pb-1 text-xs font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              chosen
                ? "press-primary bg-primary text-primary-foreground"
                : "bg-card text-foreground"
            }`}
          >
            {/* The card's shape (its slots and band), in this style's colours. */}
            <span
              aria-hidden
              data-testid="style-preview"
              className="flex flex-col border border-black/10"
              style={{
                background: fillCss(f, booth.colours),
                // (As tall as fits its share of the row, up to 84 px; its width from the card's shape. From the
                // row's own width, so it's right on a phone too.)
                height: `max(24px, min(84px, calc((${100 / STYLES_PER_ROW}cqw - ${((STYLES_PER_ROW - 1) * 8) / STYLES_PER_ROW + 18}px) * ${geo.ratio})))`,
                aspectRatio: String(1 / geo.ratio),
                padding: `${look.border * 100}%`,
                gap: `${look.border * 100}%`,
              }}
            >
              <span
                className={`grid min-h-0 flex-1 ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
                style={{ gap: "inherit" }}
              >
                {Array.from({ length: layout.shots }, (_, i) => (
                  <span
                    key={i}
                    data-testid="style-preview-slot"
                    className="min-h-0"
                    style={{ background: fLook.text, opacity: 0.18 }}
                  />
                ))}
              </span>
              <span
                className="mx-auto block h-px w-4/5"
                style={{ background: fLook.text, opacity: 0.6 }}
              />
            </span>
            <span>{FRAME_NAMES[f]}</span>
          </button>
        );
      })}
    </div>
  );

  // Done (Style), or the Done screen's two choices once you've downloaded (#19 P10, #25 P1): Back to lobby and Go
  // again, both of you; below everything.
  const next =
    done && !goAgainShown ? null : (
      <div className="mt-4 flex flex-col items-center gap-1">
        {done ? (
          <DoneChoices
            booth={booth}
            you={you}
            partnerName={partnerName}
            alone={alone}
            onAgain={onReady}
            onLobby={onLobby}
          />
        ) : (
          <ReadyBox
            you={you}
            ready={booth.ready}
            partnerName={partnerName}
            onReady={onReady}
            label="Done"
            pressedLabel="Not done"
          />
        )}
      </div>
    );

  // The card, exactly as it downloads (on a phone, first).
  const card = (
    <div
      className="order-first mx-auto w-full max-w-[var(--card-max)] [container-type:inline-size] lg:order-none lg:max-w-none"
      style={{ ["--card-max" as string]: `calc(65vh / ${geo.ratio})` }}
    >
      <div
        data-testid="style-card"
        className="shadow-[0_0_0_2px_var(--border),0_24px_40px_-24px_rgb(0_0_0/0.45)]"
        style={{
          background: fillCss(booth.frame, booth.colours),
          color: frame.text,
          padding: `${cqw(look.border)} ${cqw(look.border)} 0`,
        }}
      >
        <ol
          aria-label="Your card"
          className={`grid ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
          style={{ gap: cqw(look.border) }}
        >
          {booth.pick.map((p, slot) => (
            <li
              key={slot}
              className="relative overflow-hidden"
              style={{ aspectRatio: String(layout.photoAspect) }}
            >
              {p !== null && (
                <PhotoPair
                  photo={photos.get(p)}
                  left={sideOf(p)}
                  you={you}
                  index={p}
                  partnerName={partnerName}
                />
              )}
            </li>
          ))}
        </ol>
        <div
          ref={band}
          className="flex items-center justify-between font-hand"
          style={{ height: cqw(look.band), lineHeight: 1 }}
        >
          <span className="font-bold" style={{ fontSize: cqw(look.text) }}>
            Magnolia
          </span>
          <span data-card-date="" className="font-date" style={{ fontSize: cqw(look.text * 0.72) }}>
            {formatCardDate(date)}
          </span>
        </div>
      </div>
    </div>
  );

  // Done (#30 P31, as in the mockup): your videos stacked on the left, the card in the middle in a lilac panel, and
  // on the right the heading, Download, Lobby and Again. Phones: the card, the actions, then the videos.
  if (done)
    return (
      <div className="mt-4 [container-type:inline-size]">
        {changes}
        <div
          data-testid="done-layout"
          className="grid items-start gap-6 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_minmax(0,15rem)] lg:gap-7"
          style={geo.vars}
        >
          <section
            aria-label="Booth"
            data-testid="done-cameras"
            className="order-3 grid grid-cols-2 gap-[10px] p-[5px] lg:order-1 lg:grid-cols-1 lg:gap-5 [&>*]:aspect-video"
          >
            {cameras}
          </section>
          <div className="order-1 rounded-[30px] bg-secondary p-5 shadow-[inset_0_0_0_2px_var(--border)] sm:p-7 lg:order-2">
            {/* No taller than the screen allows (a strip is tall and thin). */}
            <div className="mx-auto" style={{ maxWidth: `min(100%, calc(72vh / ${geo.ratio}))` }}>
              {card}
            </div>
          </div>
          <div data-testid="done-actions" className="order-2 flex flex-col gap-4 lg:order-3">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-[28px] leading-tight font-black tracking-tight outline-none sm:text-[32px]"
            >
              {doneHeading(booth.layout)}
            </h2>
            {middle}
            {next}
            <p className="text-sm text-ink-soft">Download before you leave</p>
          </div>
        </div>
      </div>
    );

  return (
    <div className="mt-4">
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-center text-2xl font-black tracking-tight outline-none sm:text-3xl"
      >
        {done ? doneHeading(booth.layout) : styleHeading(booth.layout)}
      </h2>
      {changes}
      <div className="mt-3 [container-type:inline-size]">
        <div
          className="grid gap-6 lg:grid-cols-[var(--cam-w)_var(--card-w)] lg:items-start lg:justify-center"
          style={geo.vars}
        >
          {/* As tall as the card: the cameras (the same size for every layout: #19 P12), then the rest. */}
          <div data-testid="style-left" className="flex min-h-0 flex-col gap-3 lg:h-[var(--hc)]">
            <section
              aria-label="Booth"
              className="relative mx-auto grid shrink-0 grid-cols-2 gap-[10px] p-[5px]"
              style={{ aspectRatio: "16 / 9", width: "100%" }}
            >
              {cameras}
            </section>
            {middle}
            {geo.nextInLeft && next}
          </div>
          {card}
        </div>
      </div>
      {!geo.nextInLeft && next}
    </div>
  );
}

/** What your partner chose on the Done screen (a Ready from before #25 said nothing: a Go again). */
function partnerLine(partnerName: string, choice: BoothState["choice"]): string {
  const who = partnerName || "Your partner";
  return choice === "lobby"
    ? `${who} wants to go back to the lobby`
    : `${who} is ready to go again`;
}

/**
 * The Done screen's two choices (#25 P1-P3): Back to lobby on the left, Go again on the right. Each needs both of
 * you; pressing one takes back the other (the room keeps it straight). Alone, Back to lobby works on your own; Go
 * again waits for your partner.
 */
function DoneChoices({
  booth,
  you,
  partnerName,
  alone,
  onAgain,
  onLobby,
}: {
  booth: BoothState;
  you: Role;
  partnerName: string;
  alone: boolean;
  onAgain: (ready: boolean) => void;
  onLobby: (ready: boolean) => void;
}) {
  const partner: Role = you === "host" ? "guest" : "host";
  const who = partnerName || "Your partner";
  const choice = booth.choice ?? "again";
  const mine = booth.ready[you] ? choice : null;
  const theirs = !alone && booth.ready[partner] ? choice : null;
  const choiceButton = (
    which: "lobby" | "again",
    label: string,
    onPress: (ready: boolean) => void,
    disabled: boolean,
  ) => {
    const pressed = mine === which;
    return (
      // The same size either way ("Go again" / "Not yet"), so nothing moves when pressed.
      <button
        type="button"
        className={`${pressed ? button.secondary : button.primary} h-11 min-w-32 justify-center`}
        disabled={disabled && !pressed}
        onClick={() => onPress(!pressed)}
      >
        {pressed ? "Not yet" : label}
      </button>
    );
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex flex-wrap justify-center gap-3">
        {choiceButton("lobby", "Lobby", onLobby, false)}
        {choiceButton("again", "Again", onAgain, alone)}
      </div>
      <p role="status" aria-label="Ready" className="min-h-5 text-sm text-ink-soft">
        {mine && !theirs && !alone ? `Waiting for ${who}…` : ""}
        {!mine && theirs ? partnerLine(partnerName, choice) : ""}
      </p>
    </div>
  );
}

/** A strip or a card, from the layout (#30 P18): 4-cut is a strip, the rest are cards. */
function madeOf(layout: LayoutId): "strip" | "card" {
  return LAYOUTS.find((l) => l.id === layout)?.format === "strip" ? "strip" : "card";
}
export function doneHeading(layout: LayoutId): string {
  return `Your ${madeOf(layout)} is ready`;
}
export function styleHeading(layout: LayoutId): string {
  return `Style your ${madeOf(layout)}`;
}
