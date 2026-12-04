/** Pretend camera/mic streams for unit tests (jsdom has no real media). */
export class FakeTrack {
  enabled = true;
  readyState: "live" | "ended" = "live";
  constructor(readonly kind: "audio" | "video") {}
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
