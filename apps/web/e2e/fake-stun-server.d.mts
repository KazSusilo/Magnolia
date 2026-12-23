/** Types for e2e/fake-stun-server.mjs (the browser tests' STUN stand-in, #80). */
export function bindingResponse(req: Buffer, address: string, port: number): Buffer | null;
export function startFakeStun(port: number): Promise<{
  port: number;
  udpAddress: () => { address: string; port: number };
  httpAddress: () => { address: string; port: number };
  stop: () => Promise<void>;
  /** The two sockets (for the unit tests: an error after it started). */
  sockets: { udp: import("node:events").EventEmitter; http: import("node:events").EventEmitter };
}>;
