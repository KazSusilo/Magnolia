"use client";

import {
  LAYOUTS,
  cardFull,
  photoCount,
  type BoothState,
  type LayoutId,
  type Role,
} from "@magnolia/shared";
import { X } from "lucide-react";
import { useRef, useState, type DragEvent, type ReactNode, type Ref } from "react";
import { ReadyBox } from "./LayoutStep";
import type { PartnerHas } from "./photoExchange";
import { PhotoPair, type LocalPhoto } from "./ShootStep";

/**
 * Pick (#18): your card, in the layout's shape, with its empty numbered slots, and all the photos you took. Drag
 * a photo into a slot (or click it, then the slot; or Tab and Enter); one card for you both, the room decides.
 * Both press Next when every slot is filled and its photos have arrived at full quality.
 */

/**
 * How each card is drawn, like a real one (the user's reference): a thin border and the gaps between photos
 * (`border`), and the band at the bottom for Magnolia and the date (`band`), both as fractions of the card's width;
 * and how many photos per row on the left (`perRow`).
 */
const CARD_LOOK: Record<LayoutId, { border: number; band: number; perRow: number }> = {
  "4-cut": { border: 0.05, band: 0.17, perRow: 3 },
  "2-cut": { border: 0.035, band: 0.09, perRow: 4 },
  grid: { border: 0.025, band: 0.065, perRow: 6 },
  polaroid: { border: 0.055, band: 0.2, perRow: 3 },
};
const PER_ROW_CLASS: Record<number, string> = {
  3: "grid-cols-3",
  4: "grid-cols-4",
  6: "grid-cols-6",
};
/** The gaps on the left (between the cameras and the photos), and between the two columns (px). */
const GAP = 12;
const COLUMN_GAP = 24;

/**
 * The screen's geometry (#18 P5): the card's height ÷ width, and CSS for the two columns and the whole width, so
 * the left column (two 4:3 cameras, then the photos at 16:9) and the card end level. Everything is linear in the
 * widths, so it's solved exactly: with T the width, R the card's: R × ratio = a × (T − gap − R) + b.
 */
export function pickGeometry(layoutId: LayoutId, photoCount: number) {
  const layout = LAYOUTS.find((l) => l.id === layoutId)!;
  const { border, band, perRow } = CARD_LOOK[layoutId];
  const sideways = layout.orientation === "sideways";
  const across = sideways ? 2 : 1;
  const down = layout.shots / across;
  const photoWidth = (1 - (across + 1) * border) / across;
  const ratio = border + (down * photoWidth) / layout.photoAspect + (down - 1) * border + band;
  const rows = Math.ceil(photoCount / perRow);
  const a = 3 / 8 + (rows * 9) / (16 * perRow);
  const b =
    GAP - (3 * GAP) / 8 + rows * (-((perRow - 1) * GAP * 9) / (16 * perRow)) + (rows - 1) * GAP;
  return {
    ratio,
    perRow,
    border,
    band,
    columns: `minmax(0,1fr) calc((${a} * (100% - ${COLUMN_GAP}px) + ${b}px) / ${ratio + a})`,
    // No taller than the screen leaves room for (the steps, the title, Next).
    maxWidth: `calc((100vh - 19rem) * ${(ratio + a) / (ratio * a)} - ${b / a}px + ${COLUMN_GAP}px)`,
  };
}

/** Where a photo is: on the card (from a slot) or in the photos (null). */
type Held = { photo: number; from: number | null };

export interface PhotoStatus {
  /** Something to show (your half, or theirs). */
  shown: boolean;
  /** Both halves are here at full quality. */
  whole: boolean;
  /** One half is in neither browser any more. */
  lost: boolean;
}

/** What's here of photo `i`, and whether it can still arrive (#18 P3, P5). */
export function photoStatus(
  photo: LocalPhoto | undefined,
  i: number,
  partnerHas: PartnerHas | null,
): PhotoStatus {
  const mine = !!photo?.you || !!photo?.url;
  const theirs = !!photo?.partnerFull;
  const lost =
    !!partnerHas && ((!mine && !partnerHas.theirs.has(i)) || (!theirs && !partnerHas.mine.has(i)));
  return { shown: mine || !!photo?.partnerUrl, whole: mine && theirs, lost };
}

export function PickStep({
  booth,
  photos,
  you,
  partnerName,
  partnerHas,
  headingRef,
  onMove,
  onReady,
  changes,
  cameras,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  partnerName: string;
  partnerHas: PartnerHas | null;
  headingRef: Ref<HTMLHeadingElement>;
  /** Put `photo` in `slot` (null: take it off), naming what you saw there. */
  onMove: (slot: number, photo: number | null, was: number | null) => void;
  onReady: (ready: boolean) => void;
  changes: ReactNode;
  /** Your cameras, small (you still see and hear each other while choosing). */
  cameras: ReactNode;
}) {
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const count = photoCount(booth.layout);
  const [selected, setSelected] = useState<Held | null>(null);
  const dragging = useRef<Held | null>(null);
  const who = partnerName || "Your partner";
  const status = (i: number) => photoStatus(photos.get(i), i, partnerHas);
  const canPick = (i: number) => status(i).shown && !status(i).lost;

  const put = (slot: number, photo: number | null) => {
    const was = booth.pick[slot] ?? null;
    if (was !== photo) onMove(slot, photo, was);
  };
  const onSlot = (slot: number) => {
    const here = booth.pick[slot] ?? null;
    if (selected) {
      put(slot, selected.photo);
      setSelected(null);
    } else if (here !== null) {
      setSelected({ photo: here, from: slot }); // (then another slot: they swap)
    }
  };
  const onPhoto = (i: number) => {
    if (selected?.photo === i) return setSelected(null);
    const at = booth.pick.indexOf(i);
    const empty = booth.pick.indexOf(null);
    if (at === -1 && empty !== -1) {
      put(empty, i); // (the earliest empty slot)
      setSelected(null);
      return;
    }
    // A full card: pick the slot it replaces. Already on the card: pick where it moves.
    setSelected({ photo: i, from: at === -1 ? null : at });
  };
  const startDrag = (e: DragEvent, held: Held) => {
    if (!canPick(held.photo)) {
      e.preventDefault();
      return;
    }
    dragging.current = held;
    e.dataTransfer?.setData("text/plain", String(held.photo));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  const allowDrop = (e: DragEvent) => {
    if (dragging.current) e.preventDefault();
  };
  const dropOnSlot = (e: DragEvent, slot: number) => {
    e.preventDefault();
    const held = dragging.current;
    dragging.current = null;
    if (held) put(slot, held.photo);
  };
  const dropOnPhotos = (e: DragEvent) => {
    e.preventDefault();
    const held = dragging.current;
    dragging.current = null;
    if (held && held.from !== null) put(held.from, null);
  };

  // Next: every slot filled, and every photo on it here at full quality (#18 P8).
  const missing = booth.pick.find((p): p is number => p !== null && !status(p).whole);
  const full = cardFull(booth);

  // The columns are solved so the left (cameras, photos) and the card end level (#18 P5).
  const geo = pickGeometry(booth.layout, count);
  const cqw = (f: number) => `${(f * 100).toFixed(2)}cqw`;
  const twoLines = geo.band >= 0.12;
  const today = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div className="mt-6">
      <h2 ref={headingRef} tabIndex={-1} className="text-center font-hand text-2xl outline-none">
        Pick your photos
      </h2>
      <p className="text-center text-sm text-ink-soft">
        Click a photo to add it to your card, or drag it onto a slot
      </p>
      {changes}
      <div
        className="mx-auto mt-4 grid w-full gap-6 lg:max-w-[var(--pick-max)] lg:grid-cols-[var(--pick-columns)] lg:items-start"
        style={{
          ["--pick-columns" as string]: geo.columns,
          ["--pick-max" as string]: `min(100%, ${geo.maxWidth})`,
        }}
      >
        <div data-testid="pick-left" className="flex flex-col gap-3">
          <section aria-label="Booth" className="grid grid-cols-2 gap-3">
            {cameras}
          </section>
          {/* All the photos; drop one from the card here to take it off. */}
          <ol
            aria-label="Your photos"
            onDragOver={allowDrop}
            onDrop={dropOnPhotos}
            className={`grid gap-3 ${PER_ROW_CLASS[geo.perRow]}`}
          >
            {Array.from({ length: count }, (_, i) => {
              const s = status(i);
              const onCard = booth.pick.includes(i);
              const pickable = s.shown && !s.lost;
              return (
                <li key={i} className="flex flex-col gap-1">
                  <button
                    type="button"
                    aria-label={`Photo ${i + 1}`}
                    aria-pressed={selected?.photo === i && selected.from === null}
                    disabled={!pickable}
                    draggable={pickable}
                    onDragStart={(e) => startDrag(e, { photo: i, from: null })}
                    onClick={() => onPhoto(i)}
                    className={`relative block w-full overflow-hidden rounded-md border-2 ${
                      selected?.photo === i && selected.from === null
                        ? "border-blue outline-2 outline-offset-2 outline-blue"
                        : "border-ink"
                    } ${onCard ? "opacity-60" : ""} disabled:cursor-not-allowed`}
                    style={{ aspectRatio: String(layout.photoAspect) }}
                  >
                    {s.lost ? (
                      <span className="grid size-full place-items-center p-2 text-center text-xs text-ink-soft">
                        This photo was lost
                      </span>
                    ) : (
                      <PhotoPair
                        photo={photos.get(i)}
                        left={booth.shoot.photos[i] ?? booth.left}
                        you={you}
                        index={i}
                        partnerName={partnerName}
                      />
                    )}
                    {(onCard || (!s.whole && !s.lost)) && (
                      <span className="absolute bottom-1 left-1 rounded-sm bg-paper/90 px-1.5 text-[0.65rem] font-semibold text-ink">
                        {onCard ? "On the card" : "Sending…"}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        {/* The main thing: the card, where the menu is on Layout (on a phone, first). */}
        <div
          className="order-first mx-auto w-full max-w-[var(--card-max)] [container-type:inline-size] lg:order-none lg:max-w-none"
          style={{ ["--card-max" as string]: `calc(65vh / ${geo.ratio})` }}
        >
          {/* Drawn like a real card: a thin border, thin gaps, a short band for Magnolia and the date. */}
          <div
            data-testid="pick-card"
            className="rounded-[1.5cqw] shadow-[3px_3px_0_0_var(--color-ink)]"
            style={{
              backgroundImage: "linear-gradient(160deg, var(--color-pink), var(--color-blue))",
              padding: `${cqw(geo.border)} ${cqw(geo.border)} 0`,
            }}
          >
            <ol
              aria-label="Your card"
              className={`grid ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
              style={{ gap: cqw(geo.border) }}
            >
              {booth.pick.map((photo, slot) => (
                <li
                  key={slot}
                  className="relative"
                  style={{ aspectRatio: String(layout.photoAspect) }}
                >
                  <button
                    type="button"
                    aria-label={
                      photo === null
                        ? `Slot ${slot + 1}, empty`
                        : `Slot ${slot + 1}: photo ${photo + 1}`
                    }
                    aria-pressed={selected?.from === slot}
                    draggable={photo !== null}
                    onDragStart={(e) => photo !== null && startDrag(e, { photo, from: slot })}
                    onDragOver={allowDrop}
                    onDrop={(e) => dropOnSlot(e, slot)}
                    onClick={() => onSlot(slot)}
                    className={`block size-full overflow-hidden bg-paper ${
                      photo === null ? "grid place-items-center text-sm text-ink-soft" : ""
                    } ${selected?.from === slot ? "outline-3 outline-offset-1 outline-ink" : ""}`}
                  >
                    {photo === null ? (
                      slot + 1
                    ) : (
                      <PhotoPair
                        photo={photos.get(photo)}
                        left={booth.shoot.photos[photo] ?? booth.left}
                        you={you}
                        index={photo}
                        partnerName={partnerName}
                      />
                    )}
                  </button>
                  {photo !== null && (
                    <button
                      type="button"
                      aria-label={`Take photo ${photo + 1} off the card`}
                      className="absolute top-1 right-1 grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-paper"
                      onClick={() => put(slot, null)}
                    >
                      <X aria-hidden className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <div
              data-testid="card-band"
              className={`flex items-center justify-center text-paper ${twoLines ? "flex-col" : "gap-[2cqw]"}`}
              style={{ height: cqw(geo.band), lineHeight: 1 }}
            >
              <span
                className="font-hand font-bold"
                style={{ fontSize: cqw(geo.band * (twoLines ? 0.42 : 0.55)) }}
              >
                Magnolia
              </span>
              <span style={{ fontSize: cqw(geo.band * (twoLines ? 0.2 : 0.32)) }}>{today}</span>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4">
        <div className="flex flex-col items-center gap-1">
          <ReadyBox
            you={you}
            ready={booth.ready}
            partnerName={partnerName}
            onReady={onReady}
            label="Next"
            disabled={!full || missing !== undefined}
          />
          {full && missing !== undefined && !booth.ready[you] && (
            <p className="text-sm text-ink-soft">
              Waiting for {who}&apos;s photo {missing + 1}…
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
