/**
 * Opening your camera and microphone. The mic starts OFF (its track is disabled, so nothing is sent until you
 * unmute), which avoids a second permission prompt later.
 */
export type MediaProblem =
  | "denied" // you (or the browser's settings) blocked access
  | "no-camera" // no camera found
  | "in-use" // another app (Zoom, FaceTime…) is using it, or the OS blocked it
  | "insecure" // the page isn't on https (cameras only work on secure pages)
  | "unsupported" // a browser without camera support
  | "unknown";

export type OpenResult =
  { ok: true; stream: MediaStream; hasMic: boolean } | { ok: false; problem: MediaProblem };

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

/**
 * Whether you've already allowed the mic for this site (in the browser's settings). We never ask for it: the
 * booth is about the camera. Can't tell (older browsers, Firefox)? Then no.
 */
export async function micAlreadyAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    return status?.state === "granted";
  } catch {
    return false;
  }
}

/**
 * Turns the camera on. Only the camera is asked for; the mic is used too (muted to start) only if you've
 * already allowed it for this site yourself.
 */
export async function openCamera(
  getUserMedia: GetUserMedia | null = browserGetUserMedia(),
  isSecure: boolean = typeof window === "undefined" || window.isSecureContext,
  micAllowed: () => Promise<boolean> = micAlreadyAllowed,
): Promise<OpenResult> {
  if (!isSecure) return { ok: false, problem: "insecure" };
  if (!getUserMedia) return { ok: false, problem: "unsupported" };
  const opened = (stream: MediaStream): OpenResult => {
    for (const track of stream.getAudioTracks()) track.enabled = false; // mic off by default
    return { ok: true, stream, hasMic: stream.getAudioTracks().length > 0 };
  };
  const withMic = await micAllowed().catch(() => false);
  if (!withMic) {
    try {
      return opened(await getUserMedia({ video: MEDIA_CONSTRAINTS.video, audio: false }));
    } catch (error) {
      return { ok: false, problem: problemFor(error) };
    }
  }
  try {
    return opened(await getUserMedia(MEDIA_CONSTRAINTS));
  } catch (error) {
    // No microphone, or the mic blocked? Video alone is fine (sound isn't required): ask for the camera alone,
    // once. No camera, or the camera blocked: say why (the booth is about video). Never the mic alone.
    const first = problemFor(error);
    if (first === "no-camera" || first === "in-use" || first === "denied") {
      try {
        return opened(await getUserMedia({ video: MEDIA_CONSTRAINTS.video, audio: false }));
      } catch (videoError) {
        return { ok: false, problem: problemFor(videoError) };
      }
    }
    return { ok: false, problem: problemFor(error) };
  }
}

/** Turns the camera light off. */
export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

export const MEDIA_PROBLEM_MESSAGES: Record<MediaProblem, string> = {
  denied:
    "Camera access is blocked. Allow the camera for this site in your browser's address bar, then try again.",
  "no-camera": "We couldn't find a camera. Plug one in, or open this booth on your phone.",
  "in-use":
    "Your camera is busy. Close other apps using it (like Zoom or FaceTime), then try again.",
  insecure: "Cameras only work on secure (https) pages.",
  unsupported: "This browser can't use a camera. Try a recent Chrome, Safari, Firefox or Edge.",
  unknown: "Something went wrong starting your camera. Please try again.",
};
