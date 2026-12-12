/** Pretend camera/mic streams for unit tests (jsdom has no real media). */
export class FakeTrack {
  enabled = true;
  readyState: "live" | "ended" = "live";
  /** What the camera gives (a video track): 720p at 30 frames a second to start. */
  settings: { width?: number; height?: number; frameRate?: number } = {};
  /** Every size asked of it since it opened (applyConstraints). */
  asked: MediaTrackConstraints[] = [];
  /** The frame rate this pretend camera manages at 1080p (a cheap webcam: fewer). */
  fpsAt1080 = 30;
  /** Turn on to make applyConstraints fail (an old browser). */
  refuses = false;
  constructor(readonly kind: "audio" | "video") {
    if (kind === "video") this.settings = { width: 1280, height: 720, frameRate: 30 };
  }
  getSettings() {
    return { ...this.settings };
  }
  async applyConstraints(c: MediaTrackConstraints) {
    if (this.refuses) throw new Error("OverconstrainedError");
    this.asked.push(c);
    const ideal = (v: unknown) => (v as { ideal?: number } | undefined)?.ideal;
    const width = ideal(c.width) ?? this.settings.width;
    const height = ideal(c.height) ?? this.settings.height;
    this.settings = { width, height, frameRate: height === 1080 ? this.fpsAt1080 : 30 };
  }
  stop() {
    this.readyState = "ended";
  }
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  /** The browser stops the camera by itself (#42 P4: a phone call, unplugged, permission taken away). */
  endByItself() {
    this.readyState = "ended";
    for (const fn of this.listeners.get("ended") ?? []) fn();
  }
}

export class FakeStream {
  readonly tracks: FakeTrack[];
  constructor(kinds: Array<"audio" | "video"> = ["video", "audio"]) {
    this.tracks = kinds.map((k) => new FakeTrack(k));
  }
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === "audio");
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === "video");
  }
}

export const asStream = (s: FakeStream) => s as unknown as MediaStream;
