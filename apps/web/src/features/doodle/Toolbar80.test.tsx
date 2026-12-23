import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { hexToHsv } from "./parts";
import { PART1_OFF, Toolbar, type Popover, type Tool, type ToolbarProps } from "./Toolbar";

/** The toolbar with its own state, as Doodle holds it (the parts the toolbar changes). */
function Harness(
  over: Partial<ToolbarProps> & { start?: { colour?: string; pop?: Popover; tool?: Tool } } = {},
) {
  const { start = {}, ...rest } = over;
  const [tool, setTool] = useState<Tool>(start.tool ?? "brush");
  const [colour, setColour] = useState(start.colour ?? "#7c5cff");
  // (Doodle keeps the brush's size and the eraser's apart, P5; both start Medium, 18.)
  const [brushSize, setBrushSize] = useState(18);
  const [eraserSize, setEraserSize] = useState(18);
  const size = tool === "eraser" ? eraserSize : brushSize;
  const setSize = tool === "eraser" ? setEraserSize : setBrushSize;
  const [pop, setPop] = useState<Popover>(start.pop ?? null);
  const props: ToolbarProps = {
    kind: "stack",
    notYet: "lilac",
    width: 300,
    barRef: () => {},
    hidden: false,
    tool,
    setTool,
    colour,
    pickColour: setColour,
    hsv: hexToHsv(colour),
    pickHsv: () => {},
    recent: [],
    size,
    setSize,
    brushSize,
    eraserSize,
    pop,
    setPop,
    paper: { tone: "white", pattern: "blank" },
    paperAsked: null,
    pickPaper: () => {},
    canUndo: true,
    canRedo: true,
    undo: () => {},
    redo: () => {},
    onClear: () => {},
    clearPressed: false,
    onPicture: () => {},
    save: () => {},
    finishPressed: false,
    onFinish: () => {},
    zoom: 1,
    zoomBy: () => {},
    fit: () => {},
    unavailable: PART1_OFF,
    ...rest,
  };
  return <Toolbar {...props} />;
}

const toolbar = () => screen.getByTestId("doodle-toolbar");
const names = (el: HTMLElement) =>
  within(el)
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent);

describe("P14 / Matching the mockup: the toolbar", () => {
  it("a computer's three rows, in the mockup's order", () => {
    render(<Harness />);
    const rows = within(toolbar()).getAllByTestId("doodle-row");
    expect(rows).toHaveLength(3);
    expect(names(rows[0]!)).toEqual([
      "Brush (#7C5CFF, size 18)",
      "Eraser (size 18)",
      "Select",
      "Undo",
      "Redo",
    ]);
    expect(names(rows[1]!)).toEqual([
      "Paint bucket",
      "Colour picker",
      "Magic wand",
      "Paper",
      "Zoom",
    ]);
    expect(names(rows[2]!)).toEqual(["Clear the page", "Add picture", "Save as picture", "Finish"]);
  });

  it("a phone's two rows, the same order", () => {
    render(<Harness kind="phone" />);
    const rows = within(toolbar()).getAllByTestId("doodle-row");
    expect(rows).toHaveLength(2);
    expect(names(rows[0]!)).toEqual([
      "Brush (#7C5CFF, size 18)",
      "Eraser (size 18)",
      "Select",
      "Undo",
      "Redo",
      "Paint bucket",
      "Colour picker",
      "Magic wand",
      "Paper",
      "Zoom",
    ]);
    expect(names(rows[1]!)).toEqual(["Clear the page", "Add picture", "Save as picture", "Finish"]);
  });

  it("every button's title names its key (the spec's words)", () => {
    render(<Harness />);
    const title = (name: string | RegExp) =>
      screen.getByRole("button", { name }).getAttribute("title");
    expect(title(/^Brush \(/)).toBe("Brush (B): tap again for colours and sizes");
    expect(title(/^Eraser/)).toBe("Eraser (E): tap again for its size");
    expect(title("Paint bucket")).toBe("Paint bucket (G)");
    expect(title("Colour picker")).toBe("Colour picker (I)");
    expect(title("Magic wand")).toBe("Magic wand (W)");
    expect(title("Select")).toBe("Select (S)");
    expect(title("Undo")).toBe("Undo (Ctrl+Z)");
    expect(title("Redo")).toBe("Redo (Ctrl+Shift+Z or Ctrl+Y)");
    expect(title("Paper")).toBe("Paper");
    expect(title("Zoom")).toBe("Zoom (Ctrl+wheel or pinch)");
    expect(title("Clear the page")).toBe("Clear the page");
    // (The mockup's title for Add picture carries how else to add one.)
    expect(title("Add picture")).toBe("Add picture (or paste it, or drop it on the page)");
    expect(title("Save as picture")).toBe("Save as picture");
  });

  it("the brush's label has its colour (upper case) and size, and a badge in the colour", () => {
    render(<Harness start={{ colour: "#2f62d6" }} />);
    const brush = screen.getByRole("button", { name: "Brush (#2F62D6, size 18)" });
    expect(brush.querySelector("[data-brush-badge]")).toHaveStyle({ background: "#2f62d6" });
  });

  it("part 1: Select, the bucket, the colour picker, the wand, Paper, Clear, Add picture and Finish are shown but switched off (parts 2 and 3)", () => {
    render(<Harness />);
    for (const name of [
      "Select",
      "Paint bucket",
      "Colour picker",
      "Magic wand",
      "Paper",
      "Clear the page",
      "Add picture",
      "Finish",
    ])
      expect(screen.getByRole("button", { name })).toBeDisabled();
    for (const name of [/^Brush/, /^Eraser/, "Zoom", "Save as picture"])
      expect(screen.getByRole("button", { name })).toBeEnabled();
  });

  it("with nothing switched off (parts 2 and 3), they all work", () => {
    const onClear = vi.fn();
    render(<Harness unavailable={[]} onClear={onClear} />);
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Clear the page" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Finish" })).toBeEnabled();
  });

  it("P8: Undo and Redo are disabled with nothing to undo or redo", () => {
    const { rerender } = render(<Harness canUndo={false} canRedo={false} />);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
    rerender(<Harness canUndo canRedo={false} />);
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
  });

  it("Save as picture calls save", () => {
    const save = vi.fn();
    render(<Harness save={save} />);
    fireEvent.click(screen.getByRole("button", { name: "Save as picture" }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("tools are one tap: the eraser, then the brush again", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /^Eraser/ }));
    expect(screen.getByRole("button", { name: /^Eraser/ })).toHaveAttribute("aria-pressed", "true");
    // The first tap only picks it: not its pop-over yet.
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Brush/ })).toHaveAttribute("aria-pressed", "false");
    // The brush picked again: not its pop-over yet.
    fireEvent.click(screen.getByRole("button", { name: /^Brush/ }));
    expect(screen.getByRole("button", { name: /^Brush/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
  });
});

describe("P4: the brush's pop-over", () => {
  const openBrush = () => {
    fireEvent.click(screen.getByRole("button", { name: /^Brush/ }));
  };

  it("the brush tapped again opens it: 8 boxes, the rainbow box, the wheel and brightness bar, the hex field, the sizes and the 1–80 slider", () => {
    render(<Harness />);
    openBrush();
    expect(screen.getByRole("button", { name: /^Brush/ })).toHaveAttribute("aria-expanded", "true");
    const boxes = screen.getByRole("group", { name: "Colours" });
    expect(
      within(boxes)
        .getAllByRole("button")
        .map((b) => [b.getAttribute("aria-label"), b.style.background]),
    ).toEqual([
      ["Ink", "rgb(42, 35, 64)"],
      ["White", "rgb(255, 255, 255)"],
      ["Red", "rgb(239, 68, 68)"],
      ["Orange", "rgb(249, 115, 22)"],
      ["Yellow", "rgb(255, 212, 59)"],
      ["Green", "rgb(22, 163, 74)"],
      ["Blue", "rgb(47, 98, 214)"],
      ["Pink", "rgb(232, 87, 156)"],
    ]);
    // The rainbow box: the colour isn't a preset, so its title is the colour.
    expect(boxes.querySelector("[data-rainbow]")).toHaveAttribute("title", "#7c5cff");
    expect(screen.getByRole("slider", { name: "Colour wheel" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Brightness" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Hex code" })).toHaveValue("#7C5CFF");
    const sizes = screen.getByRole("group", { name: "Brush sizes" });
    expect(
      within(sizes)
        .getAllByRole("button")
        .map((b) => b.getAttribute("title")),
    ).toEqual(["Thin (6)", "Medium (18)", "Thick (48)"]);
    const slider = screen.getByRole("slider", { name: /^Brush size/ });
    expect(slider).toHaveAttribute("min", "1");
    expect(slider).toHaveAttribute("max", "80");
    expect(slider.closest("label")).toHaveAttribute("title", "Brush size");
  });

  it("with a preset colour, the rainbow box reads Pick from the wheel below", () => {
    render(<Harness start={{ colour: "#ef4444" }} />);
    openBrush();
    expect(
      screen.getByRole("group", { name: "Colours" }).querySelector("[data-rainbow]"),
    ).toHaveAttribute("title", "Pick from the wheel below");
    expect(screen.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "true");
  });

  it("a box picks its colour", () => {
    render(<Harness />);
    openBrush();
    fireEvent.click(screen.getByRole("button", { name: "Green" }));
    expect(screen.getByRole("button", { name: "Brush (#16A34A, size 18)" })).toBeInTheDocument();
  });

  it("the sizes: Thin 6, Medium 18, Thick 48; the slider at 1 and at 80", () => {
    render(<Harness />);
    openBrush();
    fireEvent.click(screen.getByRole("button", { name: /Thin/ }));
    expect(screen.getByRole("button", { name: /^Brush \(.*size 6\)$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Thick/ }));
    expect(screen.getByRole("button", { name: /size 48\)$/ })).toBeInTheDocument();
    const slider = screen.getByRole("slider", { name: /^Brush size/ });
    fireEvent.change(slider, { target: { value: "1" } });
    expect(screen.getByRole("button", { name: /size 1\)$/ })).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "80" } });
    expect(screen.getByRole("button", { name: /size 80\)$/ })).toBeInTheDocument();
  });

  /** Recent's 9 slots, in order: a colour's hex, or "empty". */
  const slots = () =>
    Array.from(screen.getByRole("group", { name: "Recent colours" }).children).map((el) =>
      el.hasAttribute("data-recent-empty")
        ? "empty"
        : el.getAttribute("aria-label")!.replace("Recent colour ", ""),
    );

  it("Recent: 9 empty slots from the start, before any colour is used", () => {
    render(<Harness />);
    openBrush();
    expect(screen.getByText("Recent")).toBeInTheDocument();
    expect(slots()).toEqual(Array(9).fill("empty"));
    // (Empty slots are only outlines: nothing to press, nothing read out.)
    expect(screen.queryAllByRole("button", { name: /^Recent colour/ })).toEqual([]);
    for (const el of screen.getByRole("group", { name: "Recent colours" }).children)
      expect(el).toHaveAttribute("aria-hidden", "true");
  });

  it("Recent: the colours fill the slots from the left, in order, the rest stay empty; a click picks one", () => {
    render(<Harness recent={["#a78bfa", "#7cc4f5"]} />);
    openBrush();
    expect(slots()).toEqual(["#a78bfa", "#7cc4f5", ...Array(7).fill("empty")]);
    fireEvent.click(screen.getByRole("button", { name: "Recent colour #7cc4f5" }));
    expect(screen.getByRole("button", { name: "Brush (#7CC4F5, size 18)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recent colour #7cc4f5" })).toHaveStyle({
      background: "#7cc4f5",
    });
  });

  it("Recent: all 9 slots full, none empty", () => {
    const nine = [
      "#000009",
      "#000008",
      "#000007",
      "#000006",
      "#000005",
      "#000004",
      "#000003",
      "#000002",
      "#000001",
    ];
    render(<Harness recent={nine} />);
    openBrush();
    expect(slots()).toEqual(nine);
  });

  it("the hex field: #RRGGBB is used straight away", () => {
    render(<Harness />);
    openBrush();
    const hex = screen.getByRole("textbox", { name: "Hex code" });
    fireEvent.change(hex, { target: { value: "#2F62D6" } });
    expect(screen.getByRole("button", { name: "Brush (#2F62D6, size 18)" })).toBeInTheDocument();
    expect(hex).not.toHaveAttribute("aria-invalid");
  });

  it("Negative: a hex code that isn't # and 6 hex digits changes nothing (and says Use #RRGGBB)", () => {
    render(<Harness />);
    openBrush();
    const hex = screen.getByRole("textbox", { name: "Hex code" });
    for (const bad of ["#12345", "#1234567", "#12345g", "2f62d6", "#abc", "", "#", "red"]) {
      fireEvent.change(hex, { target: { value: bad } });
      expect(screen.getByRole("button", { name: "Brush (#7C5CFF, size 18)" })).toBeInTheDocument();
      expect(hex).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Use #RRGGBB")).toBeInTheDocument();
    }
    // Leaving the field shows the brush's colour again.
    fireEvent.blur(hex);
    expect(hex).toHaveValue("#7C5CFF");
  });

  it("Done closes it", () => {
    render(<Harness />);
    openBrush();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
  });
});

describe("P9: the zoom pop-over", () => {
  it("− [%] + Fit; − and Fit disabled at 100 %", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom" }));
    const pop = toolbar().querySelector("[data-pop='zoom']") as HTMLElement;
    expect(names(pop)).toEqual(["Zoom out", "Zoom in", "Fit"]);
    expect(within(pop).getByText("100%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Fit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fit" })).toHaveAttribute(
      "title",
      "Fit the page (Ctrl+0)",
    );
  });

  it("+ disabled at 400 %; − ×0.8, + ×1.25, Fit", () => {
    const zoomBy = vi.fn();
    const fit = vi.fn();
    const { rerender } = render(
      <Harness zoom={4} zoomBy={zoomBy} fit={fit} start={{ pop: "zoom" }} />,
    );
    expect(screen.getByText("400%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(zoomBy).toHaveBeenLastCalledWith(0.8);
    fireEvent.click(screen.getByRole("button", { name: "Fit" }));
    expect(fit).toHaveBeenCalledTimes(1);
    rerender(<Harness zoom={2} zoomBy={zoomBy} fit={fit} start={{ pop: "zoom" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(zoomBy).toHaveBeenLastCalledWith(1.25);
    expect(screen.getByText("200%")).toBeInTheDocument();
    // Zoomed in, the Zoom button shows it's on.
    expect(screen.getByRole("button", { name: "Zoom" }).className).toContain("bg-foreground");
  });

  it("Zoom tapped again closes it", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom" }));
    expect(screen.getByRole("button", { name: "Zoom" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Zoom" }));
    expect(screen.queryByRole("button", { name: "Zoom out" })).toBeNull();
  });
});

describe("Part 3's paper pop-over (carried over, behind the switched-off Paper button)", () => {
  it("Paper colour, Paper pattern, Change the paper; Asked while it waits", () => {
    const pickPaper = vi.fn();
    const { rerender } = render(<Harness start={{ pop: "paper" }} pickPaper={pickPaper} />);
    expect(screen.getByRole("group", { name: "Paper colour" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Paper pattern" })).toBeInTheDocument();
    const change = screen.getByRole("button", { name: "Change the paper" });
    expect(change).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Night" }));
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    fireEvent.click(screen.getByRole("button", { name: "Change the paper" }));
    expect(pickPaper).toHaveBeenCalledWith({ tone: "night", pattern: "grid" });
    rerender(
      <Harness
        start={{ pop: "paper" }}
        pickPaper={pickPaper}
        paperAsked={{ tone: "night", pattern: "grid" }}
      />,
    );
    expect(screen.getByRole("button", { name: "Asked" })).toBeDisabled();
  });

  it("Finish pressed reads Not yet", () => {
    render(<Harness unavailable={[]} finishPressed />);
    expect(screen.getByRole("button", { name: "Not yet" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("P5: the eraser's own size", () => {
  const eraserButton = () => screen.getByRole("button", { name: /^Eraser/ });
  const badgeDot = () =>
    eraserButton().querySelector("[data-eraser-badge]")!.firstElementChild as HTMLElement;

  it("its label shows its size, Medium 18 to start; a small badge on its icon, in no colour", () => {
    render(<Harness start={{ colour: "#2f62d6" }} />);
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 18)");
    const badge = eraserButton().querySelector("[data-eraser-badge]");
    expect(badge).toBeInTheDocument();
    // (Colourless: never the brush's colour.)
    expect(badge!.outerHTML).not.toMatch(/2f62d6|rgb\(47, 98, 214\)/i);
  });

  it("tapped again while it's picked: its sizes, the 3 presets and the 1–80 slider, and no colours", () => {
    render(<Harness />);
    fireEvent.click(eraserButton());
    fireEvent.click(eraserButton());
    expect(eraserButton()).toHaveAttribute("aria-expanded", "true");
    const sizes = screen.getByRole("group", { name: "Eraser sizes" });
    expect(
      within(sizes)
        .getAllByRole("button")
        .map((b) => [b.getAttribute("title"), b.getAttribute("aria-pressed")]),
    ).toEqual([
      ["Thin (6)", "false"],
      ["Medium (18)", "true"],
      ["Thick (48)", "false"],
    ]);
    const slider = screen.getByRole("slider", { name: /^Eraser size/ });
    expect(slider).toHaveAttribute("min", "1");
    expect(slider).toHaveAttribute("max", "80");
    expect(slider.closest("label")).toHaveAttribute("title", "Eraser size");
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Hex code" })).toBeNull();
    expect(screen.queryByRole("slider", { name: "Colour wheel" })).toBeNull();
    expect(screen.queryByText("Recent")).toBeNull();
    expect(screen.queryByRole("group", { name: "Brush sizes" })).toBeNull();
    // Tapped once more, it closes.
    fireEvent.click(eraserButton());
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
  });

  it("its sizes change only the eraser's: the brush's label keeps the brush's own size", () => {
    render(<Harness />);
    fireEvent.click(eraserButton());
    fireEvent.click(eraserButton());
    fireEvent.click(screen.getByRole("button", { name: /Thick/ }));
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 48)");
    expect(screen.getByRole("button", { name: /^Brush/ })).toHaveAccessibleName(
      "Brush (#7C5CFF, size 18)",
    );
    const slider = screen.getByRole("slider", { name: /^Eraser size/ });
    fireEvent.change(slider, { target: { value: "1" } });
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 1)");
    fireEvent.change(slider, { target: { value: "80" } });
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 80)");
    expect(screen.getByRole("button", { name: /^Brush/ })).toHaveAccessibleName(
      "Brush (#7C5CFF, size 18)",
    );
  });

  it("the brush's sizes leave the eraser's label alone", () => {
    render(<Harness />);
    openBrushPop();
    fireEvent.click(screen.getByRole("button", { name: /Thin/ }));
    expect(screen.getByRole("button", { name: /^Brush/ })).toHaveAccessibleName(/size 6\)$/);
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 18)");
  });

  it("the badge shows the size in 3 clear steps, Thin, Medium and Thick (slider sizes to the nearest)", () => {
    render(<Harness />);
    fireEvent.click(eraserButton());
    fireEvent.click(eraserButton());
    const slider = screen.getByRole("slider", { name: /^Eraser size/ });
    const width = (v: string) => {
      fireEvent.change(slider, { target: { value: v } });
      return parseFloat(badgeDot().style.width);
    };
    const [one, thin, ten, eleven, medium, thirty, thirtyOne, thick, eighty] = [
      "1",
      "6",
      "10",
      "11",
      "18",
      "30",
      "31",
      "48",
      "80",
    ].map(width);
    // Even the smallest is plain to see (the owner: the first badge's smallest was far too small).
    expect(one).toBeGreaterThanOrEqual(5);
    expect([one, ten]).toEqual([thin, thin]);
    expect([eleven, thirty]).toEqual([medium, medium]);
    expect([thirtyOne, eighty]).toEqual([thick, thick]);
    expect(medium).toBeGreaterThan(thin!);
    expect(thick).toBeGreaterThan(medium!);
  });
});

describe("P5: the eraser's badge, the owner's pick (Steps, 2026-12-22)", () => {
  const dotAt = (size: number, kind: "stack" | "phone") => {
    const { unmount, container } = render(<Harness kind={kind} eraserSize={size} brushSize={18} />);
    const badge = container.querySelector("[data-eraser-badge]")!;
    const dot = badge.firstElementChild as HTMLElement;
    const out = {
      w: dot.style.width,
      h: dot.style.height,
      cls: badge.className,
      dotCls: dot.className,
    };
    unmount();
    return out;
  };

  it("a computer: 6 px up to 10, 8.5 px from 11 to 30, 11 px above 30", () => {
    expect([1, 6, 10].map((n) => dotAt(n, "stack").w)).toEqual(["6px", "6px", "6px"]);
    expect([11, 18, 30].map((n) => dotAt(n, "stack").w)).toEqual(["8.5px", "8.5px", "8.5px"]);
    expect([31, 48, 80].map((n) => dotAt(n, "stack").w)).toEqual(["11px", "11px", "11px"]);
    expect(dotAt(18, "stack").h).toBe("8.5px");
  });

  it("a phone: 5, 7 and 9 px, on the same boundaries", () => {
    expect([10, 11, 30, 31].map((n) => dotAt(n, "phone").w)).toEqual(["5px", "7px", "7px", "9px"]);
  });

  it("a disc the brush badge's size, in its corner, with its thin edge; the dot in no colour", () => {
    const brushBadge = (kind: "stack" | "phone") => {
      const { unmount, container } = render(<Harness kind={kind} />);
      const cls = container.querySelector("[data-brush-badge]")!.className;
      unmount();
      return cls;
    };
    for (const kind of ["stack", "phone"] as const) {
      const words = (c: string) =>
        c
          .split(" ")
          .filter((w) => /^(-?right|-?bottom|size-|shadow-|ring-)/.test(w))
          .sort();
      expect(words(dotAt(18, kind).cls)).toEqual(words(brushBadge(kind)));
      expect(dotAt(18, kind).cls).toContain("bg-card");
      expect(dotAt(18, kind).dotCls).toContain("bg-foreground/75");
    }
  });
});

function openBrushPop() {
  fireEvent.click(screen.getByRole("button", { name: /^Brush/ }));
}
