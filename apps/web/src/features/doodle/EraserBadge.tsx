/**
 * P5: the small badge on the eraser's icon, showing how big it rubs (no colour). Its own component so its look can
 * be swapped in one place: the owner is still picking the final one. For now, the mockup's current default
 * (exp/doodle-mockups 0beead6, "steps"): colourless, at the brush badge's place and with its edge (the two read as a
 * pair), a dot in 3 clear steps (Thin, Medium, Thick; slider sizes go to the nearest: up to 10, up to 30, above).
 */
export function EraserBadge({ size, phone }: { size: number; phone: boolean }) {
  const step = size <= 10 ? 0 : size <= 30 ? 1 : 2;
  const d = (phone ? [5, 7, 9] : [6, 8.5, 11])[step];
  return (
    <span
      aria-hidden
      data-eraser-badge
      className={`absolute -right-0.5 -bottom-0.5 grid ${phone ? "size-3" : "size-3.5"} place-items-center rounded-full bg-card shadow-[0_0_0_1.5px_rgb(0_0_0/0.25)] ring-2 ring-card`}
    >
      <span className="rounded-full bg-foreground/75" style={{ width: d, height: d }} />
    </span>
  );
}
