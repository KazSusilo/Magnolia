import type { Metadata, Viewport } from "next";
import { Caveat, Inter } from "next/font/google";
import "./globals.css";

// Fonts are downloaded at build time and served from our own site (no requests to Google at runtime).
const body = Inter({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const handWritten = Caveat({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-hand-written",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Magnolia",
  description: "Do things together, wherever you are.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${body.variable} ${handWritten.variable}`}>
      <body className="min-h-dvh font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
