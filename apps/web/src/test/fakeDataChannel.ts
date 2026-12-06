/**
 * A pretend WebRTC data channel for unit tests. `channelPair()` joins two of them like the two ends of a real
 * one (each message arrives at the other end shortly after, in order); a single `FakeDataChannel` lets a test
 * play the partner's end by hand (`receive`, and `sent` for what this browser sent).
 */
export class FakeDataChannel {
  readyState: "connecting" | "open" | "closing" | "closed" = "open";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  binaryType = "blob";
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onbufferedamountlow: (() => void) | null = null;
  /** Everything sent from this end (text or binary). */
  sent: Array<string | ArrayBuffer> = [];
  /** The other end (`channelPair`). */
  other: FakeDataChannel | null = null;

  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (this.readyState !== "open") throw new Error("InvalidStateError: the channel isn't open");
    const copy =
      typeof data === "string"
        ? data
        : data instanceof ArrayBuffer
          ? data.slice(0)
          : (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
    this.sent.push(copy);
    const to = this.other;
    if (to) queueMicrotask(() => to.readyState === "open" && to.onmessage?.({ data: copy }));
  }

  close() {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    this.onclose?.();
    const to = this.other;
    if (to && to.readyState !== "closed") queueMicrotask(() => to.close());
  }

  /** The test plays the other end: a message arrives here. */
  receive(data: string | ArrayBuffer) {
    this.onmessage?.({ data });
  }

  /** What was sent as text, parsed. */
  get texts(): Array<Record<string, unknown>> {
    return this.sent
      .filter((m): m is string => typeof m === "string")
      .map((m) => JSON.parse(m) as Record<string, unknown>);
  }
}

export function channelPair(): [FakeDataChannel, FakeDataChannel] {
  const a = new FakeDataChannel();
  const b = new FakeDataChannel();
  a.other = b;
  b.other = a;
  return [a, b];
}

/**
 * A pretend JPEG of `bytes` bytes: the JPEG marker (FF D8), a frame header saying its size (SOF0: `width` ×
 * `height`, 960×1080 unless said), then `fill` bytes (the last byte is `fill`, for pretend decoders).
 */
export function fakeJpeg(
  bytes = 1000,
  fill = 7,
  { width = 960, height = 1080 }: { width?: number; height?: number } = {},
): Blob {
  const data = new Uint8Array(Math.max(bytes, 21)).fill(fill);
  // FF D8 | FF C0, length 17, precision 8, height, width, 3 components (9 bytes)
  data.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08], 0);
  data.set([height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03], 7);
  data.set([1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 12);
  return new Blob([data], { type: "image/jpeg" });
}
