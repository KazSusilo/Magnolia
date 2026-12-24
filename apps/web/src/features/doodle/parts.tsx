"use client";

// #80: small pieces, carried over from the mockup's parts.tsx (exp/doodle-mockups 38525f7): the colour wheel, its
// brightness bar and a chip (the page's lines, toasts and, in part 3, the request pop-up). The mockup's camera
// placeholders are the real call tiles here. The colour maths (hue, saturation, brightness) is the mockup's paint.ts.
import { useRef, type CSSProperties, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
import type { Palette } from "@/features/call/CallTiles";

// --- Colours (the wheel works in hue, saturation and brightness) ---

export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)]
    .map((x) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return { h: (h + 360) % 360, s: max ? d / max : 0, v: max };
}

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
        background: `radial-gradient(closest-side, white, rgb(255 255 255 / 0)), conic-gradient(${Array.from({ length: 13 }, (_, k) => `hsl(${k * 30} 100% 50%)`).join(",")})`,
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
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
        background: `linear-gradient(to right, black, ${hsvToHex({ ...hsv, v: 1 })})`,
        ["--here" as string]: hsvToHex(hsv),
      }}
    />
  );
}

export function Chip({
  children,
  pal,
  ask,
}: {
  children: ReactNode;
  pal?: Palette;
  /** (Part 3) A request (Not now, Agree) from this person: two lines, the words then the buttons, on the page's card
   * tinted 18 % with their colour and ringed in it; the words in the page's text colour (AA in every room colour,
   * light and dark: 9.3:1 or more). */
  ask?: Palette;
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

/**
 * #83 P21 (the mockup's `waiting`): your own request, one line: "Waiting for {who} to agree to {what}" and Cancel.
 * (Clear and Paper here; the room's Finish uses it too: "finish".)
 */
export function WaitingLine({
  who,
  what,
  onCancel,
}: {
  /** "your partner", or their name. */
  who: string;
  what: string;
  onCancel: () => void;
}) {
  return (
    <Chip>
      Waiting for {who} to agree to {what}
      <button type="button" className="text-ink-soft underline" onClick={onCancel}>
        Cancel
      </button>
    </Chip>
  );
}

/**
 * #83 P21 (the mockup's `asked`, round 8): your partner's request, two lines: "{Who} wants to {what}", then Not now
 * and Agree, Agree on the right, tinted in the asker's room colour. A newer one just replaces it (key it by its words,
 * so the pop-up comes again).
 */
export function AskedLine({
  who,
  what,
  pal,
  onAgree,
  onNotNow,
  agreeOff,
}: {
  /** "Your partner", or their name. */
  who: string;
  what: string;
  pal: Palette;
  onAgree: () => void;
  onNotNow: () => void;
  /** Agree off, titled "Your partner needs to be here" (Finish's, while the drawing isn't connected). */
  agreeOff?: boolean;
}) {
  return (
    <Chip ask={pal}>
      <span data-ask-text>
        {who} wants to {what}
      </span>
      {/* (The two buttons stay together, Agree on the right, when a narrow screen wraps the line.) */}
      <span className="flex shrink-0 gap-2">
        <button type="button" className={`${button.secondary} h-8 px-3 py-0`} onClick={onNotNow}>
          Not now
        </button>
        <button
          type="button"
          className={`${button.primary} h-8 px-3 py-0 text-sm`}
          onClick={onAgree}
          disabled={agreeOff}
          {...(agreeOff ? { title: "Your partner needs to be here" } : {})}
        >
          Agree
        </button>
      </span>
    </Chip>
  );
}
