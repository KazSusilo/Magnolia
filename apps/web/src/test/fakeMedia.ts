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
