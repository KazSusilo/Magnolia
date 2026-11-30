import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Photobooth · Magnolia" };

/** Placeholder until the photobooth create/join page lands in its own PR. */
export default function PhotoboothPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-5 text-center">
      <h1 className="font-hand text-6xl font-bold">Photobooth</h1>
      <p className="text-ink-soft">Being built right now. Check back soon!</p>
      <Link
        href="/"
        className="text-sm font-semibold text-pink-ink underline-offset-4 hover:underline"
      >
        ← Back to activities
      </Link>
    </main>
  );
}
