/**
 * A pretend 2D canvas for jsdom (which has none): it records every call with the drawing state it was made in, so
 * tests can check what was drawn, in what order, on which canvas.
 */

export interface CanvasCall {
  /** The canvas it was drawn on (its name). */
  on: string;
  op: string;
  args: unknown[];
  gco: string;
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
}

const STATE = [
  "globalCompositeOperation",
  "strokeStyle",
  "fillStyle",
  "lineWidth",
  "lineCap",
  "lineJoin",
] as const;
type State = Record<(typeof STATE)[number], unknown>;

export interface FakeCanvas {
  name: string;
  width: number;
  height: number;
  getContext(kind: "2d"): CanvasRenderingContext2D;
  toBlob(cb: (b: Blob | null) => void, type?: string): void;
}

/** A recording context; `calls` is shared so tests can see the order across canvases. */
export function fakeContext(name: string, calls: CanvasCall[]) {
  const stack: State[] = [];
  const ctx = {
    globalCompositeOperation: "source-over",
    strokeStyle: "#000000" as unknown,
    fillStyle: "#000000" as unknown,
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    save() {
      stack.push(Object.fromEntries(STATE.map((k) => [k, ctx[k]])) as State);
      record("save", []);
    },
    restore() {
      const s = stack.pop();
      if (s) Object.assign(ctx, s);
      record("restore", []);
    },
    getImageData: (x: number, y: number, w: number, h: number) => {
      record("getImageData", [x, y, w, h]);
      return { data: new Uint8ClampedArray(w * h * 4).fill(7), width: w, height: h };
    },
    createImageData: (w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
  } as Record<string, unknown> & State;
  const record = (op: string, args: unknown[]) =>
    calls.push({
      on: name,
      op,
      args,
      gco: ctx.globalCompositeOperation as string,
      strokeStyle: ctx.strokeStyle,
      fillStyle: ctx.fillStyle,
      lineWidth: ctx.lineWidth as number,
      lineCap: ctx.lineCap as string,
      lineJoin: ctx.lineJoin as string,
    });
  for (const op of [
    "beginPath",
    "moveTo",
    "lineTo",
    "quadraticCurveTo",
    "arc",
    "stroke",
    "fill",
    "fillRect",
    "clearRect",
    "drawImage",
    // (#82: pictures are placed turned round their middle; areas are put down as pixels.)
    "translate",
    "rotate",
    "putImageData",
    // (#82: a stroke clipped to a selection's box.)
    "rect",
    "clip",
  ])
    ctx[op] = (...args: unknown[]) => record(op, args);
  return ctx as unknown as CanvasRenderingContext2D;
}

/** A canvas with a recording context; `toBlob` gives a Blob that names the canvas and its size. */
export function fakeCanvas(name: string, width: number, height: number, calls: CanvasCall[]) {
  const ctx = fakeContext(name, calls);
  const c: FakeCanvas = {
    name,
    width,
    height,
    getContext: () => ctx,
    toBlob: (cb, type) => cb(new Blob([`${name} ${c.width}x${c.height}`], { type })),
  };
  return c;
}
