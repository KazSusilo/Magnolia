/**
 * #80 P2: the layout's sizes (carried over from the mockup's `geometry`, exp/doodle-mockups 38525f7): the page as
 * big as it can be, then the cameras as big as what's left allows.
 */

/** A computer (1,024 px wide and up): the cameras stacked in a left column. A phone: side by side above. */
export type Kind = "stack" | "phone";

/** The page's shape: 4:3, locked (P3). */
export const RATIO = 4 / 3;
/** The gap between the column and the page, and between the column's pieces. */
export const GAP = 16;
/** The left column's width, at least and at most. */
export const COL_MIN = 240;
export const COL_MAX = 420;
/** A camera's height on a computer, at least. */
export const CAM_MIN = 80;
/** A phone's cameras' height, at least (the page shrinks for them). */
export const PHONE_CAM_MIN = 110;
/** A phone's gap between the pieces (and between the two cameras). */
export const PHONE_GAP = 12;

export type Geo = {
  /** The page's width and height on screen. */
  pw: number;
  ph: number;
  /** Each camera's width and height. */
  camW: number;
  camH: number;
  /** The space to the right of the column (the page's area); on a phone the whole width. */
  centre: number;
  /** The left column's width; on a phone the whole width. */
  col: number;
};

/** `W` × `H`: the room's main area (under the glass bar); `bar`: the toolbar's measured size. */
export function geometry(kind: Kind, W: number, H: number, bar: { w: number; h: number }): Geo {
  const r = RATIO;
  if (kind === "phone") {
    let pw = W;
    let ph = W / r;
    let camH = Math.min(H - bar.h - ph - 2 * PHONE_GAP, ((W - PHONE_GAP) / 2) * (4 / 3));
    if (camH < PHONE_CAM_MIN) {
      camH = PHONE_CAM_MIN;
      ph = H - bar.h - camH - 2 * PHONE_GAP;
      pw = Math.min(W, ph * r);
      ph = pw / r;
    }
    return { pw, ph, camW: (camH * 3) / 4, camH, centre: W, col: W };
  }
  let ph = H;
  let pw = H * r;
  let col = W - pw - GAP;
  if (col < COL_MIN) {
    col = COL_MIN;
    pw = W - col - GAP;
    ph = pw / r;
  }
  col = Math.min(col, COL_MAX);
  const camH = Math.max(CAM_MIN, Math.min((col * 4) / 3, (H - bar.h - 2 * GAP) / 2));
  const camW = Math.min(col, (camH * 4) / 3);
  return { pw, ph, camW, camH, centre: W - col - GAP, col };
}
