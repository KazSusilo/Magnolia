import { Heart } from "lucide-react";
import Link from "next/link";
import { Squiggle } from "@/components/Squiggle";
import { ActivityGrid } from "@/features/activities/ActivityGrid";
import { ThemeToggle } from "@/features/theme/theme";
import { APP_VERSION } from "@/lib/version";

export default function HomePage() {
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-12 sm:py-20">
      <ThemeToggle className="absolute top-5 right-5" />
      <header className="mb-12 text-center sm:mb-16">
        <h1 className="relative inline-block font-hand text-7xl font-bold sm:text-8xl">
          Magnolia
          <Squiggle className="absolute -bottom-2 left-0 h-4 w-full" />
        </h1>
        <p className="mt-6 text-lg">Be together, wherever</p>
        <p className="mt-1 text-sm text-ink-soft">Pick an activity, share your code, have fun</p>
      </header>

      <main className="flex-1">
        <h2 className="sr-only">Activities</h2>
        <ActivityGrid />
      </main>

      <footer className="mt-16 flex items-center justify-center gap-1.5 text-sm font-bold text-ink-soft">
        made for connection
        <Heart aria-hidden className="size-4 fill-pink text-pink" />
      </footer>
      {/* #48 P10: which version this is (for bug reports), small in the corner; #51 P7: the privacy page under it. */}
      <p className="absolute right-5 bottom-5 flex flex-col items-end gap-0.5 text-xs text-ink-soft">
        v{APP_VERSION}
        <Link href="/privacy" className="underline-offset-2 hover:underline">
          Privacy
        </Link>
      </p>
    </div>
  );
}
