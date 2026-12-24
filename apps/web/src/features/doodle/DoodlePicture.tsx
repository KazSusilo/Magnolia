"use client";

// #83 (#80 P27): Doodle's page picture, carried over from the owner's mockup (exp/doodle-mockups 0beead6,
// mockup-doodle/Picture.tsx, rounds 5 to 8) as it is: one card that never changes size, silent, looping on a 40 ms
// clock; off screen (or in a hidden tab) it stops and carries on from where it was; with less motion, one still
// picture (the finished drawing, nobody on it).
//
// Drawn the way people draw. Each line speeds up and slows down (a hand's minimum-jerk curve), wobbles a little and
// lifts between lines; the pointers move like a hand between spots (quick, eased, overshooting a touch, slightly
// curved), never gliding. You draw the house and fill it with the bucket, then the hills; your partner draws the sun
// with its rays, a picture frame and two flowers (stem, leaves, petals, middle). You paste a photo (a made-up
// landscape), move it onto the frame, turn it (the angle showing) and fit it in. Both pointers leave; the finished
// piece stays for 2.5 s; then Clear page's ripple from the middle wipes it clean, back to the blank page the loop
// starts on (no jump). The hands 5 % slower (round 8); your partner's pointer says "Partner"; you Blue, your partner
// Pink (the mockup's defaults, as Stacked's picture). Only the mockup panel's ?pic= moment is left behind.
import { Brush, Eraser, MousePointer2, PaintBucket } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  BLUE,
  CLEAR_AT,
  DONE,
  DOOR,
  FRAME,
  HOUSE,
  INK,
  LENGTH,
  PHOTO,
  PINK,
  RIPPLE_AT,
  RIPPLE_MS,
  TICK_MS,
  WIN,
  linePath,
  mj,
  path,
  pointerAt,
  ripple,
  them,
  you,
  type Pt,
  type Tool,
} from "./loop";

/** The picture's clock (as Stacked's): runs while it's on screen and the tab is showing; with less motion, still. */
function useClock(el: React.RefObject<HTMLElement | null>): { t: number; still: boolean } {
  const [t, setT] = useState(0);
  const [isStill, setStill] = useState(false);
  const [shown, setShown] = useState(true);
  const [tabShown, setTabShown] = useState(true);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStill(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined" || !el.current) return;
    const watch = new IntersectionObserver((e) => setShown(e.some((x) => x.isIntersecting)));
    watch.observe(el.current);
    return () => watch.disconnect();
  }, [el]);
  useEffect(() => {
    const seen = () => setTabShown(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);
  useEffect(() => {
    if (isStill || !shown || !tabShown) return;
    const id = setInterval(() => setT((x) => x + TICK_MS), TICK_MS);
    return () => clearInterval(id);
  }, [isStill, shown, tabShown]);
  return { t, still: isStill };
}

type Pal = { colour: string; ink: string };

export function DoodlePicture({ you: me = BLUE, partner = PINK }: { you?: Pal; partner?: Pal }) {
  const el = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, "");
  const { t: clock, still } = useClock(el);
  const L = LENGTH;
  // With less motion: the finished drawing, nobody on the page.
  const t = still ? DONE + 600 : clock % L;

  // The photo: where it is, how big and how far turned, from your hand's marks.
  const m = you.marks;
  const k = (a: string, b: string) => mj((t - m[a]!) / (m[b]! - m[a]!));
  const pasted = t >= m.paste!;
  const start = { c: [212, 118] as Pt, w: 52, h: 38 };
  const c =
    t < m.moved0!
      ? start.c
      : ([
          start.c[0] + (FRAME.c[0] - start.c[0]) * k("moved0", "moved1"),
          start.c[1] + (FRAME.c[1] - start.c[1]) * k("moved0", "moved1"),
        ] as Pt);
  const rot = t < m.turn0! ? 0 : FRAME.deg * k("turn0", "turn1");
  const fit = t < m.fit0! ? 0 : k("fit0", "fit1");
  const pw = start.w + (PHOTO.w - start.w) * fit;
  const ph = start.h + (PHOTO.h - start.h) * fit;
  const placing = pasted && t < m.placed!;
  const turning = t >= m.turn0! && t < m.turn1! + 200;
  const fillK = t < m.fill! ? -1 : mj((t - m.fill!) / 520);
  const cleared = t >= RIPPLE_AT + RIPPLE_MS;
  const rippleK = t >= RIPPLE_AT ? Math.min(1, (t - RIPPLE_AT) / RIPPLE_MS) : 0;
  const rippleR = 260 * (1 - (1 - rippleK) ** 3);

  const lines = [...you.lines, ...them.lines];
  const pointers: Array<{
    p: { at: Pt; tool: Tool } | null;
    col: { colour: string; ink: string };
    label: string;
  }> = [
    { p: pointerAt(you, t), col: me, label: "You" },
    { p: pointerAt(them, t), col: partner, label: "Partner" },
    { p: pointerAt(ripple, t), col: me, label: "You" },
  ];

  const page = (
    <svg viewBox="0 0 400 300" className="block size-full" aria-hidden>
      <defs>
        <clipPath id={`${id}-house`}>
          <path
            clipRule="evenodd"
            d={`M${HOUSE.x0} ${HOUSE.y0}H${HOUSE.x1}V${HOUSE.y1}H${HOUSE.x0}Z M${DOOR.x0} ${DOOR.y0}H${DOOR.x1}V${DOOR.y1}H${DOOR.x0}Z M${WIN.x0} ${WIN.y0}H${WIN.x1}V${WIN.y1}H${WIN.x0}Z`}
          />
        </clipPath>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={INK.sky[0]} />
          <stop offset="0.62" stopColor={INK.sky[1]} />
          <stop offset="0.63" stopColor={INK.sky[2]} />
          <stop offset="1" stopColor={INK.sky[3]} />
        </linearGradient>
        <mask id={`${id}-wipe`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="440" height="340">
          <rect x="-20" y="-20" width="440" height="340" fill={INK.maskShow} />
          {rippleK > 0 && (
            <path
              d={path(
                Array.from({ length: 73 }, (_, i) => {
                  const a = (i / 72) * Math.PI * 2;
                  const r = rippleR * (1 + 0.06 * Math.sin(a * 7 + rippleK * 9));
                  return [200 + r * Math.cos(a), 150 + r * Math.sin(a)] as Pt;
                }),
              )}
              fill={INK.maskHide}
            />
          )}
        </mask>
      </defs>
      <rect width="400" height="300" fill={INK.paper} />
      {!cleared && (
        <g mask={`url(#${id}-wipe)`}>
          {fillK >= 0 && (
            <g clipPath={`url(#${id}-house)`}>
              <circle cx="80" cy="180" r={150 * fillK} fill={INK.fill} />
            </g>
          )}
          {lines.map((l, i) => {
            const d = linePath(l, t);
            return (
              d && (
                <path
                  key={i}
                  d={d}
                  fill="none"
                  stroke={l.colour}
                  strokeWidth={l.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )
            );
          })}
          {pasted && (
            <g transform={`translate(${c[0]} ${c[1]}) rotate(${rot})`}>
              {/* A made-up landscape: sky, a sun, hills, a lake. */}
              <svg
                x={-pw / 2}
                y={-ph / 2}
                width={pw}
                height={ph}
                viewBox="0 0 60 44"
                preserveAspectRatio="none"
              >
                <rect width="60" height="44" fill={`url(#${id}-sky)`} />
                <circle cx="44" cy="11" r="5" fill={INK.photoSun} />
                <path d="M0 30 L14 17 L24 26 L36 13 L52 28 L60 23 V44 H0Z" fill={INK.photoHills} />
                <path d="M0 36 Q30 30 60 36 V44 H0Z" fill={INK.photoLake} />
              </svg>
              {placing && (
                <g fill={INK.handle} stroke={me.colour} strokeWidth="1.3">
                  <rect
                    x={-pw / 2 - 3}
                    y={-ph / 2 - 3}
                    width={pw + 6}
                    height={ph + 6}
                    fill="none"
                    strokeDasharray="4 3"
                  />
                  {[
                    [-1, -1],
                    [1, -1],
                    [-1, 1],
                    [1, 1],
                  ].map(([sx, sy]) => (
                    <rect
                      key={`${sx}${sy}`}
                      x={(sx! * (pw + 6)) / 2 - 3}
                      y={(sy! * (ph + 6)) / 2 - 3}
                      width="6"
                      height="6"
                      rx="1.5"
                    />
                  ))}
                  <line x1="0" y1={-ph / 2 - 3} x2="0" y2={-ph / 2 - 10} />
                  <circle cx="0" cy={-ph / 2 - 13} r="3.5" />
                </g>
              )}
            </g>
          )}
        </g>
      )}
      {/* The ripple's edge, and two fainter rings behind it. */}
      {rippleK > 0 && rippleK < 1 && (
        <g fill="none" stroke={me.colour}>
          <circle
            cx="200"
            cy="150"
            r={rippleR}
            strokeOpacity={0.5 * (1 - rippleK)}
            strokeWidth="6"
          />
          <circle
            cx="200"
            cy="150"
            r={rippleR * 0.72}
            strokeOpacity={0.28 * (1 - rippleK)}
            strokeWidth="3"
          />
          <circle
            cx="200"
            cy="150"
            r={rippleR * 0.48}
            strokeOpacity={0.16 * (1 - rippleK)}
            strokeWidth="2"
          />
        </g>
      )}
    </svg>
  );

  const tagIcon = (tool: Tool): ReactNode =>
    tool === "bucket" ? (
      <PaintBucket className="size-3" />
    ) : tool === "eraser" ? (
      <Eraser className="size-3" />
    ) : tool === "pointer" ? (
      <MousePointer2 className="size-3" />
    ) : (
      <Brush className="size-3" />
    );

  return (
    <div
      ref={el}
      data-testid="doodle-picture"
      data-tick={Math.round(t)}
      data-length={L}
      data-done={DONE}
      data-clear={CLEAR_AT}
      aria-hidden
      className="flex h-[28rem] flex-col rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]"
    >
      <div className="cc-win-lilac relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-[20px] p-4">
        <div
          className="relative aspect-[4/3] max-h-full w-full overflow-hidden rounded-[14px] shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]"
          style={{ maxWidth: "calc((28rem - 4rem) * 4 / 3)" }}
        >
          {page}
          {turning && (
            <span
              data-angle
              className="absolute -translate-x-1/2 rounded-full bg-foreground px-2 py-0.5 text-xs font-extrabold text-background tabular-nums"
              style={{
                left: `${(c[0] / 400) * 100}%`,
                top: `${((c[1] - ph / 2 - 40) / 300) * 100}%`,
              }}
            >
              {Math.round(rot)}°
            </span>
          )}
          {pointers.map(
            ({ p, col, label }, i) =>
              p && (
                <div
                  key={i}
                  data-pointer={i}
                  className="pointer-events-none absolute"
                  style={{ left: `${(p.at[0] / 400) * 100}%`, top: `${(p.at[1] / 300) * 100}%` }}
                >
                  <span
                    className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white"
                    style={{
                      background: col.colour,
                      boxShadow: `0 0 0 2px ${col.colour}, 0 2px 6px rgb(0 0 0 / 0.3)`,
                    }}
                  />
                  <span
                    className={`absolute top-2 ${p.at[0] > 300 ? "right-2.5" : "left-2.5"} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-white shadow-[0_2px_6px_rgb(0_0_0/0.25)]`}
                    style={{ background: col.ink }}
                  >
                    {tagIcon(p.tool)}
                    {label}
                  </span>
                </div>
              ),
          )}
        </div>
      </div>
    </div>
  );
}
