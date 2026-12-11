"use client";

import { useEffect, useRef, useState } from "react";
import type { CallController } from "./call";
import { SizeLabel, type SizeLabelText } from "./quality";
import { SignalMeter, placeBars, type Placed } from "./signal";

/** The bars for both tiles, and the "1080p" / "720p" label for your partner's (#38 P6). */
type Both = { you: Placed | null; partner: Placed | null; partnerSize: SizeLabelText | null };
const NONE: Both = { you: null, partner: null, partnerSize: null };
const same = (a: Placed | null, b: Placed | null) =>
  a === b || (!!a && !!b && a.bars === b.bars && a.whose === b.whose);

/**
 * The signal bars for both tiles (#36 P10), read once a second: what you receive of your partner (while their
 * camera is on) and what you send (while yours is), placed on whoever's connection is the problem. What their
 * browser said (camera size, "held back") is read from the controller each second (#36 review: never a re-render
 * per message).
 */
export function useConnectionBars(
  controller: CallController | null,
  { mine, theirs }: { mine: boolean; theirs: boolean },
): Both {
  const [placed, setPlaced] = useState<Both>(NONE);
  // One meter per picture: a new one only when that picture starts (#36 review: your camera toggling doesn't
  // restart your partner's).
  const incoming = useRef(new SignalMeter());
  const outgoing = useRef(new SignalMeter({ startHidden: true }));
  const sizeLabel = useRef(new SizeLabel());
  useEffect(() => {
    if (!theirs) return;
    incoming.current = new SignalMeter();
    sizeLabel.current.restart(); // (a new picture: its first size isn't a step)
  }, [theirs]);
  useEffect(() => {
    if (mine) outgoing.current = new SignalMeter({ startHidden: true });
  }, [mine]);
  useEffect(() => {
    if (!controller || (!mine && !theirs)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPlaced(NONE);
      return;
    }
    let gone = false;
    const id = setInterval(() => {
      void Promise.all([
        theirs ? controller.videoSample() : Promise.resolve(null),
        mine ? controller.sendingSample() : Promise.resolve(null),
      ]).then(([got, sent]) => {
        if (gone) return;
        const now = Date.now();
        const { camera, held } = controller.partnerInfo();
        const inBars = theirs ? incoming.current.next(got, now, camera ?? 720) : null;
        // Your own picture counts only while it's held back for bandwidth (your upload). Nothing going out (the
        // call dropped): yours go, rather than freezing (#36 review).
        let outBars = null;
        if (mine && sent) {
          const sample = sent.held ? sent.sample : { ...sent.sample, shortSide: 4320, fps: 60 };
          outBars = outgoing.current.next(sample, now, sent.camera ?? 720);
        } else if (mine) {
          outgoing.current = new SignalMeter({ startHidden: true });
        }
        const next = {
          ...placeBars({ incoming: inBars, outgoing: outBars, partnerHeld: held }),
          partnerSize: theirs ? sizeLabel.current.next(got?.shortSide ?? null, now) : null,
        };
        setPlaced((was) =>
          same(was.you, next.you) &&
          same(was.partner, next.partner) &&
          was.partnerSize === next.partnerSize
            ? was
            : next,
        );
      });
    }, 1_000);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [controller, mine, theirs]);
  return placed;
}
