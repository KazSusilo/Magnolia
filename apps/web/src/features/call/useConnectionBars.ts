"use client";

import { useEffect, useRef, useState } from "react";
import type { CallController } from "./call";
import { SignalMeter, placeBars, type Placed } from "./signal";

/**
 * The signal bars for both tiles (#36 P10), read once a second: what you receive of your partner (while their
 * camera is on) and what you send (while yours is), placed on whoever's connection is the problem.
 */
export function useConnectionBars(
  controller: CallController | null,
  {
    mine,
    theirs,
    partnerCamera,
    partnerHeld,
  }: { mine: boolean; theirs: boolean; partnerCamera?: number; partnerHeld?: boolean },
): { you: Placed | null; partner: Placed | null } {
  const [placed, setPlaced] = useState<{ you: Placed | null; partner: Placed | null }>({
    you: null,
    partner: null,
  });
  const latest = useRef({ partnerCamera, partnerHeld });
  useEffect(() => {
    latest.current = { partnerCamera, partnerHeld };
  }, [partnerCamera, partnerHeld]);
  useEffect(() => {
    if (!controller || (!mine && !theirs)) return;
    // A new meter for each new picture (a camera turned on, or the call starting).
    const incoming = new SignalMeter();
    const outgoing = new SignalMeter({ startHidden: true });
    let gone = false;
    const id = setInterval(() => {
      void Promise.all([
        theirs ? controller.videoSample() : Promise.resolve(null),
        mine ? controller.sendingSample() : Promise.resolve(null),
      ]).then(([got, sent]) => {
        if (gone) return;
        const now = Date.now();
        const { partnerCamera: camera, partnerHeld: held } = latest.current;
        const inBars = theirs ? incoming.next(got, now, camera ?? 720) : null;
        // (Your own picture counts only while it's held back for bandwidth: that's your upload.)
        const outSample =
          sent && (sent.held ? sent.sample : { ...sent.sample, shortSide: 4320, fps: 60 });
        const outBars = mine ? outgoing.next(outSample, now, sent?.camera ?? 720) : null;
        setPlaced(placeBars({ incoming: inBars, outgoing: outBars, partnerHeld: held }));
      });
    }, 1_000);
    return () => {
      gone = true;
      clearInterval(id);
      setPlaced({ you: null, partner: null });
    };
  }, [controller, mine, theirs]);
  return placed;
}
