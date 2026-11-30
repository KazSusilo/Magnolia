import { isValidRoomCode, normalizeRoomCode } from "@magnolia/shared";

export { Room } from "./room";

/**
 * Entry point. Routes:
 *   GET /health              -> liveness check
 *   GET /rooms/:code/ws      -> WebSocket into that room's Durable Object
 *
 * Public by design (anonymous users join with a room code). Abuse guardrails from
 * packages/shared/src/limits.ts are added here as each feature lands.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({ ok: true });
    }

    const match = url.pathname.match(/^\/rooms\/([^/]+)\/ws$/);
    if (match?.[1]) {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected a WebSocket upgrade", { status: 426 });
      }
      const code = normalizeRoomCode(decodeURIComponent(match[1]));
      if (!isValidRoomCode(code)) {
        return new Response("Invalid room code", { status: 400 });
      }
      const room = env.ROOMS.get(env.ROOMS.idFromName(code));
      return room.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
