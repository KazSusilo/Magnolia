import type { ReactNode } from "react";

/**
 * Pick, Style and Done in one arrangement (#30 P39), so the cameras never move between them: your two cameras
 * stacked on the left, the card in the middle (in a lilac panel, as big as the screen allows), and on the right the
 * heading, what to do and the buttons. Phones: the card, then the right column, then the cameras.
 */
export function StepColumns({
  cameras,
  card,
  ratio,
  side,
}: {
  cameras: ReactNode;
  /** The card, drawn in `cqw` of its own width. */
  card: ReactNode;
  /** The card's height ÷ width (so it never runs taller than the screen). */
  ratio: number;
  side: ReactNode;
}) {
  return (
    <div
      data-testid="step-columns"
      className="mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_minmax(0,21rem)] lg:gap-7"
    >
      <section
        aria-label="Booth"
        data-testid="step-cameras"
        className="order-3 grid grid-cols-2 gap-[10px] p-[5px] lg:order-1 lg:grid-cols-1 lg:gap-5 [&>*]:aspect-video"
      >
        {cameras}
      </section>
      <div className="order-1 rounded-[30px] bg-secondary p-4 shadow-[inset_0_0_0_2px_var(--border)] sm:p-6 lg:order-2">
        <div
          className="mx-auto [container-type:inline-size]"
          style={{ maxWidth: `min(100%, calc((100vh - 12rem) / ${ratio}))` }}
        >
          {card}
        </div>
      </div>
      <div
        data-testid="step-side"
        // (Buttons fill the column, lined up with the heading and options.)
        className="order-2 flex min-w-0 flex-col gap-4 lg:order-3 [&_.ready-box]:items-stretch [&_.ready-box>button]:w-full"
      >
        {side}
      </div>
    </div>
  );
}

/** Stops the card being saved from the page (#30 P40): no right-click / long-press menu, no dragging it out. */
export const noSave = {
  onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  onDragStart: (e: { preventDefault: () => void; target: unknown }) => {
    // (In-app moves between slots set their own drag data on the buttons; an image dragged out is stopped.)
    if (e.target instanceof HTMLImageElement) e.preventDefault();
  },
};
