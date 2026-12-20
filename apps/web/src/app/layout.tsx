import type { Metadata, Viewport } from "next";
import { MockupPanel } from "@/features/mockup-cubes/panel";
import { Atkinson_Hyperlegible, Caveat, Gaegu, Nunito } from "next/font/google";
import { SiteStats } from "@/features/stats/SiteStats";
import { themeScript } from "@/features/theme/theme";
import "./globals.css";

// Fonts are downloaded at build time and served from our own site (no requests to Google at runtime).
// #30 P2: Nunito for everything; Caveat only for the logo; Atkinson Hyperlegible for the room code.
const body = Nunito({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const handWritten = Caveat({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-hand-written",
  display: "swap",
});
// #30 P29: the card's date, in a playful handwriting (not the logo's).
const dateFace = Gaegu({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-date-face",
  display: "swap",
});
const legible = Atkinson_Hyperlegible({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-legible",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Magnolia",
  description: "Do things together, wherever you are.",
};

// The browser's own bar matches the page (light and dark, #30 P5).
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1830" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // (The theme class is set by the script before React loads, so the server's and the browser's differ.)
    <html
      lang="en"
      suppressHydrationWarning
      className={`${body.variable} ${handWritten.variable} ${legible.variable} ${dateFace.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh font-sans text-foreground antialiased">
        {children}
        {/* MOCKUP: the options to compare (exp/cube-count-mockups only). */}
        <MockupPanel />
        {/* #52: the stats (off without a project key). */}
        <SiteStats />
      </body>
    </html>
  );
}
