/**
 * Opening your camera and microphone. The mic starts OFF (its track is disabled, so nothing is sent until you
 * unmute), which avoids a second permission prompt later. You can join with sound only (the camera is never
 * asked for) and add the camera later.
 */
export type MediaProblem =
  | "denied" // you (or the browser's settings) blocked access
  | "no-camera" // no camera found
  | "in-use" // another app (Zoom, FaceTime…) is using it, or the OS blocked it
  | "insecure" // the page isn't on https (cameras only work on secure pages)
  | "unsupported" // a browser without camera support
  | "unknown";

export type OpenResult =
  | {
      ok: true;
      stream: MediaStream;
      hasMic: boolean;
      /** Asked for the camera but only got the mic (no camera, or it's busy): why. */
      cameraProblem?: MediaProblem | null;
    }
  | { ok: false; problem: MediaProblem };

/** What to ask the browser for. */
export interface MediaWant {
  camera: boolean;
  mic: boolean;
}

/** What we ask for: 720p from the front camera, and a cleaned-up mic. */
export const MEDIA_CONSTRAINTS: MediaStreamConstraints = {
  video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

type GetUserMedia = (constraints: MediaStreamConstraints) => Promise<MediaStream>;

function browserGetUserMedia(): GetUserMedia | null {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return (c) => navigator.mediaDevices.getUserMedia(c);
}

export function problemFor(error: unknown): MediaProblem {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "no-camera";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "in-use";
    case "SecurityError":
      return "insecure";
    default:
      return "unknown";
  }
}

export async function openMedia(
  want: MediaWant,
  getUserMedia: GetUserMedia | null = browserGetUserMedia(),
  isSecure: boolean = typeof window === "undefined" || window.isSecureContext,
): Promise<OpenResult> {
  if (!isSecure) return { ok: false, problem: "insecure" };
  if (!getUserMedia) return { ok: false, problem: "unsupported" };
  const ask = (camera: boolean, mic: boolean) =>
    getUserMedia({
      video: camera ? MEDIA_CONSTRAINTS.video : false,
      audio: mic ? MEDIA_CONSTRAINTS.audio : false,
    });
  const opened = (stream: MediaStream, cameraProblem: MediaProblem | null = null): OpenResult => {
    for (const track of stream.getAudioTracks()) track.enabled = false; // mic off by default
    return { ok: true, stream, hasMic: stream.getAudioTracks().length > 0, cameraProblem };
  };

  // Just one of them (sound only, or adding the camera later): ask for exactly that.
  if (!want.camera || !want.mic) {
    try {
      return opened(await ask(want.camera, want.mic));
    } catch (error) {
      return { ok: false, problem: problemFor(error) };
    }
  }
  try {
    return opened(await ask(true, true));
  } catch (error) {
    // Blocked: don't ask again behind your back (a second prompt would be a surprise). You can choose
    // "Join with sound only" yourself.
    const first = problemFor(error);
    if (first !== "no-camera" && first !== "in-use") return { ok: false, problem: first };
    // A device is missing or busy. No mic? Video alone is still fine. No camera? Join with sound only.
    let cameraProblem: MediaProblem;
    try {
      return opened(await ask(true, false));
    } catch (videoError) {
      cameraProblem = problemFor(videoError);
    }
    try {
      return opened(await ask(false, true), cameraProblem);
    } catch {
      return { ok: false, problem: cameraProblem };
    }
  }
}

/** Turns the camera light off. */
export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

export const MEDIA_PROBLEM_MESSAGES: Record<MediaProblem, string> = {
  denied:
    "Camera access is blocked. Allow the camera (and mic) for this site in your browser's address bar, then try again.",
  "no-camera": "We couldn't find a camera. Plug one in or check it's turned on, then try again.",
  "in-use":
    "Your camera is busy. Close other apps using it (like Zoom or FaceTime), then try again.",
  insecure: "Cameras only work on secure (https) pages.",
  unsupported: "This browser can't use a camera. Try a recent Chrome, Safari, Firefox or Edge.",
  unknown: "Something went wrong starting your camera. Please try again.",
};

/** The same problems, when it was the microphone you asked for (Join with sound only). */
export const MIC_PROBLEM_MESSAGES: Record<MediaProblem, string> = {
  denied:
    "Microphone access is blocked. Allow the mic for this site in your browser's address bar, then try again.",
  "no-camera":
    "We couldn't find a microphone. Plug one in or check it's turned on, then try again.",
  "in-use": "Your microphone is busy. Close other apps using it, then try again.",
  insecure: "Microphones only work on secure (https) pages.",
  unsupported: "This browser can't use a microphone. Try a recent Chrome, Safari, Firefox or Edge.",
  unknown: "Something went wrong starting your microphone. Please try again.",
};
