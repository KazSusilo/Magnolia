import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// jsdom doesn't implement <dialog>'s modal methods; give tests a minimal stand-in.
if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
}

// Radix (the tag menu, dialogs) measures with ResizeObserver, which jsdom lacks.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// jsdom has no matchMedia (dark mode and reduced motion ask it); tests that care replace it.
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
// jsdom videos can't play; a tile with a stream calls play().
if (typeof HTMLMediaElement !== "undefined") {
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
    writable: true,
  });
}

// Invalid HTML nesting (a button inside a button, a <div> inside a <p>…) fails the test that caused it: React only
// warns in the console, which is how it slipped through until the user saw it while trying #38.
const NESTING = /cannot be a descendant of|cannot contain a nested|cannot be a child of/;
let nesting: string[] = [];
const realError = console.error;
beforeEach(() => {
  nesting = [];
  console.error = (...args: unknown[]) => {
    const text = args.map(String).join(" ");
    if (NESTING.test(text)) nesting.push(text.slice(0, 200));
    realError(...args);
  };
});
afterEach(() => {
  console.error = realError;
  if (nesting.length) throw new Error(`Invalid HTML nesting: ${nesting[0]}`);
});
