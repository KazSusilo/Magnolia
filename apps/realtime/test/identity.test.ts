import { describe, expect, it } from "vitest";
import { ipBucket, networkKey } from "../src/identity";

describe("ipBucket: what an IP's limits are counted against", () => {
  it("uses the full address for IPv4", () => {
    expect(ipBucket("203.0.113.7")).toBe("203.0.113.7");
  });

  it("groups IPv6 by /64, so rotating through one home's addresses doesn't reset the limits", () => {
    const a = ipBucket("2001:db8:1234:5678:aaaa:bbbb:cccc:dddd");
    const b = ipBucket("2001:db8:1234:5678::1");
    expect(a).toBe("2001:db8:1234:5678::/64");
    expect(b).toBe(a);
  });

  it("keeps different /64s separate (different homes)", () => {
    expect(ipBucket("2001:db8:1234:5678::1")).not.toBe(ipBucket("2001:db8:1234:5679::1"));
  });

  it("treats different spellings of the same address the same", () => {
    expect(ipBucket("2001:0DB8:0000:0000::1")).toBe(ipBucket("2001:db8::2"));
    expect(ipBucket("2001:db8::1%eth0")).toBe(ipBucket("2001:db8::9"));
  });

  it("treats IPv4-mapped IPv6 as the IPv4 address", () => {
    expect(ipBucket("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ipBucket("::ffff:cb00:7107")).toBe("203.0.113.7");
  });

  it("falls back to the raw value for anything unparseable (still counted, just not grouped)", () => {
    for (const odd of ["unknown", "1::2::3", "zzzz::1", "1:2:3", "::ffff:999.1.1.1"]) {
      expect(ipBucket(odd)).toBe(odd);
    }
  });
});

describe("networkKey: the local-test switch can't loosen production", () => {
  const req = (url: string) => new Request(url, { headers: { "CF-Connecting-IP": "203.0.113.7" } });
  const env = (flag?: string) => ({ LOCAL_DEV_IP_LIMITS_PER_DEVICE: flag }) as unknown as Env;

  it("counts by IP normally", () => {
    expect(networkKey(req("http://127.0.0.1:8787/rooms"), env(), "dev1")).toBe("203.0.113.7");
  });

  it("with the switch on and a local server, each device counts as its own network", () => {
    expect(networkKey(req("http://127.0.0.1:8787/rooms"), env("true"), "dev1")).toBe(
      "203.0.113.7#dev1",
    );
    expect(networkKey(req("http://localhost:8787/rooms"), env("true"), "dev1")).toBe(
      "203.0.113.7#dev1",
    );
  });

  it("is ignored on a real domain, even if someone sets it in production", () => {
    expect(networkKey(req("https://realtime.magnolia.example/rooms"), env("true"), "dev1")).toBe(
      "203.0.113.7",
    );
  });

  it('only exactly "true" turns it on', () => {
    expect(networkKey(req("http://127.0.0.1:8787/rooms"), env("1"), "dev1")).toBe("203.0.113.7");
  });
});
