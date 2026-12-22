"use client";

// MOCKUP (exp/doodle-mockups): small pieces: the colour wheel, its brightness bar, the camera placeholders, a chip.
import { Mic, Moon, Video } from "lucide-react";
import { useRef, type CSSProperties, type ReactNode } from "react";
import { hsvToHex, type Hsv } from "./paint";

export type Pal = { colour: string; ink: string; tint: string };

export function Wheel({ hsv, onChange, px }: { hsv: Hsv; onChange: (v: Hsv) => void; px: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const s = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
    onChange({ h, s, v: hsv.v < 0.2 ? 1 : hsv.v });
  };
  const a = (hsv.h * Math.PI) / 180;
  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Colour wheel"
      aria-valuenow={Math.round(hsv.h)}
      tabIndex={0}
      className="relative shrink-0 cursor-crosshair touch-none rounded-full shadow-[0_0_0_2px_var(--border)]"
      style={{
        width: px,
        height: px,
        background: `radial-gradient(closest-side, #fff, rgb(255 255 255 / 0)), conic-gradient(${Array.from({ length: 13 }, (_, k) => `hsl(${k * 30} 100% 50%)`).join(",")})`,
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => e.buttons && pick(e)}
    >
      <span className="absolute inset-0 rounded-full bg-black" style={{ opacity: 1 - hsv.v }} />
      <span
        className="absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25),0_1px_4px_rgb(0_0_0/0.35)]"
        style={{
          left: `${50 + 50 * hsv.s * Math.sin(a)}%`,
          top: `${50 - 50 * hsv.s * Math.cos(a)}%`,
          background: hsvToHex(hsv),
        }}
      />
    </div>
  );
}

export function Brightness({
  hsv,
  onChange,
  thin = false,
}: {
  hsv: Hsv;
  onChange: (v: Hsv) => void;
  thin?: boolean;
}) {
  return (
    <input
      type="range"
      min={0}
      max={100}
      value={Math.round(hsv.v * 100)}
      aria-label="Brightness"
      onChange={(e) => onChange({ ...hsv, v: Number(e.target.value) / 100 })}
      className={`colour-bar w-full cursor-pointer appearance-none rounded-full ${thin ? "doodle-thin h-5" : "h-7"}`}
      style={{
        background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv, v: 1 })})`,
        ["--here" as string]: hsvToHex(hsv),
      }}
    />
  );
}

// --- The cameras (placeholders with the real tiles' corners: the time, the name tag and its bars, the buttons) ---

export function Tile({
  who,
  pal,
  className = "",
  small = false,
  wide = false,
  w,
  h,
}: {
  who: string;
  pal: Pal;
  className?: string;
  small?: boolean;
  wide?: boolean;
  /** (Round 2: the size the layout gives it, in pixels.) */
  w?: number;
  h?: number;
}) {
  return (
    <figure
      className={`halo relative shrink-0 rounded-[22px] bg-card ${w ? "" : wide ? "aspect-[4/3]" : "aspect-[3/4]"} ${small ? "rounded-[16px]" : ""} ${className}`}
      style={{ "--person-color": pal.colour, width: w, height: h } as CSSProperties}
    >
      <div
        className={`absolute inset-0 grid place-items-center overflow-hidden ${small ? "rounded-[14px]" : "rounded-[20px]"}`}
        style={{
          background: `linear-gradient(160deg, color-mix(in oklch, ${pal.colour} 30%, var(--muted)), var(--muted))`,
        }}
      >
        <span className={`${small ? "text-xl" : "text-4xl"} font-black text-foreground/25`}>
          {who}
        </span>
      </div>
      {!small && (
        <>
          <span className="absolute top-2.5 right-2.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-black/60 px-2.5 text-xs font-bold text-white tabular-nums">
            <Moon aria-hidden className="size-3.5 opacity-80" />
            {who === "You" ? "21:41" : "14:41"}
          </span>
          <span className="absolute right-2.5 bottom-2.5 flex gap-1.5">
            {[Mic, Video].map((Icon, k) => (
              <span
                key={k}
                className="grid size-8 place-items-center rounded-full bg-black/60 text-white"
              >
                <Icon aria-hidden className="size-4" />
              </span>
            ))}
          </span>
        </>
      )}
      <figcaption
        className={`absolute inline-flex items-center gap-1.5 rounded-full bg-[var(--on-video)] font-bold text-[var(--on-video-foreground)] ${small ? "bottom-1.5 left-1.5 h-6 px-2 text-[11px]" : "bottom-2.5 left-2.5 h-8 px-3 text-sm"}`}
      >
        <span className="size-2.5 rounded-full" style={{ background: pal.colour }} />
        {who}
      </figcaption>
    </figure>
  );
}

export function Chip({
  children,
  pal,
  ask,
}: {
  children: ReactNode;
  pal?: Pal;
  /** Round 8 (final): a request (Not now, Agree) from this person: two lines, the words then the buttons, on the
   * page's card tinted 18 % with their colour and ringed in it; the words in the page's text colour (AA in every room
   * colour, light and dark: 9.3:1 or more). */
  ask?: Pal;
}) {
  const style: CSSProperties | undefined = ask
    ? {
        background: `color-mix(in srgb, ${ask.colour} 18%, var(--card))`,
        color: "var(--foreground)",
        boxShadow: `0 0 0 2px ${ask.colour}, 0 3px 0 var(--edge)`,
      }
    : pal
      ? { background: pal.tint, color: pal.ink }
      : undefined;
  return (
    <span
      role="status"
      data-ask={ask ? "" : undefined}
      className={`dd-pop inline-flex items-center justify-center gap-x-2 gap-y-1 rounded-[18px] bg-card px-3.5 py-1.5 text-xs font-bold shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)] sm:text-sm ${ask ? "flex-col gap-y-1.5 py-2 text-center" : "flex-wrap"}`}
      style={style}
    >
      {children}
    </span>
  );
}

export const Dot = ({ c }: { c: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: c }} />
);
