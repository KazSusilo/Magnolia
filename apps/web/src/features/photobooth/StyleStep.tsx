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

/** The frames sit in one row of 3, each in the photo's shape (so the columns end level, as on Pick). */
const FRAMES_PER_ROW = 3;

/** CSS for a frame's fill: one colour, or top to bottom. */
function fillCss(frame: Frame): string {
  const { fill } = frameLook(frame);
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
  changes: ReactNode;
  cameras: ReactNode;
  /** Your partner has left (the Done screen stays yours: #19 P11). */
  alone?: boolean;
  fileDeps?: Partial<CardFileDeps>;
}) {
  const done = booth.step === "done";
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const look = CARD_FRAME[booth.layout];
  const frame = frameLook(booth.frame);
  const geo = pickGeometry(booth.layout, FRAMES_PER_ROW, { perRow: FRAMES_PER_ROW });
  const cqw = (f: number) => `${(f * 100).toFixed(2)}cqw`;
  // The host's date (#19 P9); until the room has it, your own.
  const date = booth.date ?? localCardDate(new Date());
  const band = useRef<HTMLDivElement>(null);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState(false);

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

  const download = async () => {
    if (!ready || making) return;
    const makeCard = fileDeps.makeCard ?? browserFileDeps.makeCard;
    const saveFile = fileDeps.saveFile ?? browserFileDeps.saveFile;
    setMaking(true);
    setFailed(false);
    try {
      const font = (band.current && getComputedStyle(band.current).fontFamily) || "cursive";
      const file = await makeCard({
        layout: booth.layout,
        frame: booth.frame,
        date,
        photos: halves as Array<[Blob, Blob]>,
        font,
      });
      if (file) saveFile(file, cardFileName(booth.layout, date));
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setMaking(false);
    }
  };

  // Where the shots were on Pick: the frames (Style), or Download (Done). One row of the photo's shape tall.
  const row = done ? (
    <div className="grid grid-cols-3">
      <div aria-hidden className="invisible col-start-1 row-start-1 aspect-video" />
      <div className="col-span-3 row-start-1 flex flex-col items-center justify-center gap-1">
        <button
          type="button"
          className={`${button.primary} h-11 min-w-32 justify-center`}
          disabled={!ready || making}
          onClick={download}
        >
          Download
        </button>
        <p role="status" className="min-h-5 text-center text-sm text-ink-soft">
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
        {alone && (
          <p className="text-center text-sm text-ink-soft">
            {partnerName || "Your partner"} left. You can still download your card.
          </p>
        )}
      </div>
    </div>
  ) : (
    // The styles (#19 P1): small cards previewing your card in each, in one row that scrolls sideways.
    <div className="relative grid grid-cols-3">
      <div aria-hidden className="invisible col-start-1 row-start-1 aspect-video" />
      <div
        role="group"
        aria-label="Styles"
        className="absolute inset-0 flex gap-2 overflow-y-hidden pb-1"
        style={{ overflowX: "auto" }}
      >
        {FRAMES.map((f) => {
          const chosen = booth.frame === f;
          const fLook = frameLook(f);
          return (
            <button
              key={f}
              type="button"
              aria-pressed={chosen}
              onClick={() => !chosen && onFrame(f)}
              className={`flex h-full shrink-0 flex-col items-center gap-1 rounded-md border-[1.5px] bg-paper px-2 pt-2 pb-1 text-xs font-semibold text-ink ${
                chosen ? "border-blue outline-2 -outline-offset-2 outline-blue" : "border-ink/20"
              }`}
            >
              {/* The card's shape (its slots and band), in this style's colours. */}
              <span
                aria-hidden
                data-testid="style-preview"
                className="flex shrink-0 flex-col border border-ink/10"
                style={{
                  background: fillCss(f),
                  // (Its height from the row, its width from the card's shape.)
                  height: "calc(100% - 1.5rem)",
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
    </div>
  );

  // Done (Style), or Go again (the Done screen: #19 P10), both of you.
  const next = (inLeft: boolean) => (
    <div
      className={`flex items-center gap-1 ${
        inLeft
          ? "flex-col-reverse justify-start lg:h-[88px] [&>div]:flex-col-reverse"
          : "mt-4 flex-col"
      }`}
    >
      <ReadyBox
        you={you}
        ready={booth.ready}
        partnerName={partnerName}
        onReady={onReady}
        label={done ? "Go again" : "Done"}
        pressedLabel={done ? "Not yet" : "Not done"}
        disabled={done && alone}
      />
      {done && (
        <p className="text-center text-xs text-ink-soft">
          Download first: your photos are cleared when you go again.
        </p>
      )}
    </div>
  );

  return (
    <div className="mt-4">
      <h2 ref={headingRef} tabIndex={-1} className="text-center font-hand text-2xl outline-none">
        {done ? "Your card is ready" : "Style your card"}
      </h2>
      {changes}
      <div className="mt-3 [container-type:inline-size]">
        <div
          className="grid gap-6 lg:grid-cols-[var(--left-w)_var(--card-w)] lg:items-center lg:justify-center"
          style={{
            ["--hc" as string]: geo.cardHeight,
            ["--left-w" as string]: geo.leftWidth,
            ["--card-w" as string]: geo.cardWidth,
          }}
        >
          <div className="flex flex-col gap-3">
            <section
              aria-label="Booth"
              className="relative mx-auto grid grid-cols-2 overflow-hidden rounded-md"
              style={{ aspectRatio: "16 / 9", width: `${geo.cameras * 100}%` }}
            >
              {cameras}
            </section>
            {row}
            {geo.nextInLeft && next(true)}
          </div>
          {/* The card, exactly as it downloads (on a phone, first). */}
          <div
            className="order-first mx-auto w-full max-w-[var(--card-max)] [container-type:inline-size] lg:order-none lg:max-w-none"
            style={{ ["--card-max" as string]: `calc(65vh / ${geo.ratio})` }}
          >
            <div
              data-testid="style-card"
              className="rounded-sm border-2 border-ink shadow-[3px_3px_0_0_var(--color-ink)]"
              style={{
                background: fillCss(booth.frame),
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
                <span style={{ fontSize: cqw(look.text * 0.72) }}>{formatCardDate(date)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!geo.nextInLeft && next(false)}
    </div>
  );
}
