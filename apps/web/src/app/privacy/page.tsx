import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/features/theme/theme";

export const metadata: Metadata = { title: "Privacy · Magnolia" };

/** #52 P7: the privacy page, in the owner's four lines. No contact details. */
export default function PrivacyPage() {
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-5 py-12 leading-relaxed">
      <ThemeToggle className="absolute top-5 right-5" />
      <Link href="/" className="text-sm text-ink-soft underline">
        ← Home
      </Link>
      <h1 className="font-hand text-5xl font-bold">Privacy</h1>
      <ul className="flex list-disc flex-col gap-3 pl-5">
        <li>
          Your video, sound and photos go straight between you and your partner. They never touch
          our servers.
        </li>
        <li>
          We track how Magnolia gets used, such as rooms created, connection issues and activities
          played, to make a better experience for everyone.
        </li>
        <li>We never collect your name, your room&apos;s code, your photos or anything you say.</li>
        <li>Nothing is stored on your device to track you.</li>
      </ul>
    </div>
  );
}
