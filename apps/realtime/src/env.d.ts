// Bindings available to the Worker (must match wrangler.jsonc).
declare namespace Cloudflare {
  interface Env {
    ROOMS: DurableObjectNamespace<import("./room").Room>;
  }
  interface Exports {
    default: Fetcher;
  }
}

type Env = Cloudflare.Env;
