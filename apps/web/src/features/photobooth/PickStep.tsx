"use client";

import { LAYOUTS, cardFull, photoCount, type BoothState, type Role } from "@magnolia/shared";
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

  return (
    <div className="mt-6">
      <h2 ref={headingRef} tabIndex={-1} className="text-center font-hand text-2xl outline-none">
        Pick your photos
      </h2>
      <p className="text-center text-sm text-ink-soft">
        Drag {layout.shots === 1 ? "a photo" : `${layout.shots} photos`} onto your card (or click a
        photo, then a slot)
      </p>
      {changes}
      <div className="mt-4 grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
        {/* The card, in the layout's shape (#18 P5). */}
        <div
          data-testid="pick-card"
          className="mx-auto rounded-md border-2 border-ink bg-paper p-[4%] shadow-[4px_4px_0_0_var(--color-ink)] [--card-max:90vw] lg:[--card-max:42vw]"
          style={{
            aspectRatio: String(layout.cardAspect),
            // (Sized from the screen, not the column: the column sizes to the card, so a % would be 0.)
            width: `min(calc(60vh * ${layout.cardAspect}), var(--card-max))`,
          }}
        >
          <ol
            aria-label="Your card"
            className={`grid gap-[4%] ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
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
                  className={`block size-full overflow-hidden rounded-sm ${
                    photo === null
                      ? "grid place-items-center border-2 border-dashed border-ink/30 text-sm text-ink-soft"
                      : "border-2 border-ink"
                  } ${selected?.from === slot ? "outline-2 outline-offset-2 outline-blue" : ""}`}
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
                    className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-paper"
                    onClick={() => put(slot, null)}
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="flex flex-col gap-4">
          <section aria-label="Booth" className="mx-auto grid w-full max-w-sm grid-cols-2 gap-2">
            {cameras}
          </section>
          {/* All the photos; drop one from the card here to take it off. */}
          <ol
            aria-label="Your photos"
            onDragOver={allowDrop}
            onDrop={dropOnPhotos}
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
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
                    onClick={() =>
                      setSelected((h) =>
                        h?.photo === i && h.from === null ? null : { photo: i, from: null },
                      )
                    }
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
    </div>
  );
}
