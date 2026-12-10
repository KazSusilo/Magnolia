import { DEFAULT_BOOTH, type BoothState } from "@magnolia/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LayoutChooser, layoutCopy } from "@/features/photobooth/LayoutStep";
import { PickStep } from "@/features/photobooth/PickStep";
import { StyleChooser } from "@/features/photobooth/StyleStep";

/** #30 round 3 (tests written from docs/specs/30-ui-revamp.md, P33-P42, before the code). */

const onLayout = (
  layouts: BoothState["layouts"],
  layout: BoothState["layout"] = layouts.host,
): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "layout",
  layouts,
  layout,
});
const chooser = (
  booth: BoothState,
  p: Partial<React.ComponentProps<typeof LayoutChooser>> = {},
) => {
  const props: React.ComponentProps<typeof LayoutChooser> = {
    booth,
    you: "host",
    partnerName: "Sam",
    together: true,
    myColour: "#e8579c",
    partnerColour: "#4a86e8",
    onChoose: vi.fn(),
    ready: <button type="button">Select</button>,
    ...p,
  };
  render(<LayoutChooser {...props} />);
  return props;
};

describe("P33: Layout, picked like the lobby", () => {
  it("the list shows just the names: Classic, Grid, 2 cut, Polaroid", () => {
    chooser(onLayout({ host: "4-cut", guest: "4-cut" }));
    const names = within(screen.getByRole("radiogroup", { name: "Layout" }))
      .getAllByRole("radio")
      .map((r) => r.getAttribute("aria-label")?.split(",")[0]);
    expect(names).toEqual(["Classic", "Grid", "2 cut", "Polaroid"]);
    expect(
      within(screen.getByTestId("layout-list")).queryByText("Instant photo"),
    ).not.toBeInTheDocument();
    expect(layoutCopy("4-cut").name).toBe("Classic");
  });

  it("the panel describes your pick and its numbers: photos taken, photos you keep (changed by #32 P13: '4 kept')", () => {
    chooser(onLayout({ host: "4-cut", guest: "4-cut" }));
    const panel = screen.getByTestId("layout-panel");
    expect(panel).toHaveTextContent("6 taken");
    expect(panel).toHaveTextContent("4 kept");
    expect(panel).toHaveTextContent("You both picked");
    expect(within(panel).getByRole("button", { name: "Select" })).toBeInTheDocument();
  });

  it("your dot and Sam's; when you differ, Select stays (no 'Go to' button) (changed by #32 P16: the shortcut is Sam's line under Select, tested in polish32)", () => {
    const p = chooser(onLayout({ host: "4-cut", guest: "grid" }));
    expect(screen.getByRole("radio", { name: /^Grid, Sam's pick/ })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("radio", { name: /^Classic/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Grid, Sam's pick/ }));
    expect(p.onChoose).toHaveBeenCalledWith("grid");
    expect(screen.queryByText("Choose the same layout to start")).not.toBeInTheDocument();
  });

  it("clicking a layout picks it for you", () => {
    const p = chooser(onLayout({ host: "4-cut", guest: "4-cut" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Polaroid/ }));
    expect(p.onChoose).toHaveBeenCalledWith("polaroid");
  });
});

describe("P34: previews at the card's real proportions, without the logo or date", () => {
  it("no 'Magnolia' or date in the preview", () => {
    chooser(onLayout({ host: "grid", guest: "grid" }));
    const preview = screen.getByTestId("layout-preview");
    expect(preview).not.toHaveTextContent("Magnolia");
    expect(preview).not.toHaveTextContent(/\d{4}/);
  });

  it("every layout's border is the same share of the card's width as the real card", () => {
    // (The grid's border used to look thicker: the preview now uses the card's own measurements.)
    for (const id of ["4-cut", "grid", "2-cut", "polaroid"] as const) {
      document.body.innerHTML = "";
      chooser(onLayout({ host: id, guest: id }));
      const frame = screen.getByTestId("layout-preview").querySelector<HTMLElement>("[data-card]")!;
      expect(frame.dataset.borderShare, id).toBe(frame.dataset.realBorderShare);
    }
  });
});

const pickBooth = (): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "pick",
  layout: "2-cut",
  layouts: { host: "2-cut", guest: "2-cut" },
  pick: [0, null],
  pickBy: ["guest", null],
  shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: ["host", "host", "host", "host"] },
});
function pick(booth = pickBooth()) {
  render(
    <PickStep
      booth={booth}
      photos={new Map()}
      you="host"
      partnerName="Sam"
      partnerHas={null}
      headingRef={{ current: null }}
      onMove={vi.fn()}
      onReady={vi.fn()}
      changes={null}
      cameras={null}
      colours={{ host: "#e8579c", guest: "#4a86e8" }}
    />,
  );
}

describe("P35: Pick shows who placed each photo", () => {
  it("a placed photo has its placer's dot; an empty slot has none", () => {
    pick();
    const [first, second] = within(screen.getByRole("list", { name: "Your card" })).getAllByRole(
      "listitem",
    );
    expect(first!.querySelector("[data-placed-by]")?.getAttribute("data-placed-by")).toBe("guest");
    expect(second!.querySelector("[data-placed-by]")).toBeNull();
  });
});

describe("P36: Pick's card is black in dark mode", () => {
  it("white paper in light mode, the black frame in dark", () => {
    pick();
    expect(screen.getByTestId("pick-card")).toHaveClass("bg-white", "dark:bg-neutral-900");
  });
});

describe("P40: the card can't be saved from the page", () => {
  it("no right-click save and no dragging it out", () => {
    pick();
    const card = screen.getByTestId("pick-card");
    const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    card.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(card).toHaveClass("select-none");
  });
});

const onStyle = (frames: BoothState["frames"]): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "style",
  layout: "2-cut",
  frames,
  frame: frames.host === frames.guest ? frames.host : "white",
});
function style(booth: BoothState) {
  const onFrame = vi.fn();
  render(
    <StyleChooser
      booth={booth}
      you="host"
      partnerName="Sam"
      together
      myColour="#e8579c"
      partnerColour="#4a86e8"
      onFrame={onFrame}
      ready={<button type="button">Done</button>}
    />,
  );
  return onFrame;
}

describe("P38: Style, picked like the lobby, in tabs", () => {
  it("two groups: Classic (the plain colours) and Special (the gradient) (changed by #32 P27)", () => {
    style(onStyle({ host: "white", guest: "white" }));
    const tabs = within(screen.getByRole("tablist", { name: "Kinds of style" })).getAllByRole(
      "tab",
    );
    expect(tabs.map((t) => t.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Classic",
      "Special",
    ]);
    expect(screen.queryByRole("radio", { name: /^Gradient/ })).not.toBeInTheDocument();
    fireEvent.click(tabs[1]!);
    expect(screen.getByRole("radio", { name: /^Gradient/ })).toBeInTheDocument();
  });

  it("when you differ, the button stays (no 'Go to' button) (changed by #32 P29: the shortcut is Sam's line under Select, tested in polish32)", () => {
    const onFrame = style(onStyle({ host: "white", guest: "black" }));
    expect(screen.getByRole("radio", { name: /^Black, Sam's pick/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument(); // (the ready slot this test passes in)
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Black, Sam's pick/ }));
    expect(onFrame).toHaveBeenCalledWith("black");
  });

  it("agreed: Done", () => {
    style(onStyle({ host: "pink", guest: "pink" }));
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  });
});
