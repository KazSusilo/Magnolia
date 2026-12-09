import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Caveat, Nunito } from "next/font/google";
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
      className={`${body.variable} ${handWritten.variable} ${legible.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh font-sans text-foreground antialiased">{children}</body>
    </html>
  );
}
