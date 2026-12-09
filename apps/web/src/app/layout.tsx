import type { Metadata, Viewport } from "next";
import { Caveat, Inter, Geist } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});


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
    <html lang="en" className={cn(body.variable, handWritten.variable, "font-sans", geist.variable)}>
      <body className="min-h-dvh font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
