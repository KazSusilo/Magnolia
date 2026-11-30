import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Magnolia",
  description: "Do things together, wherever you are.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-rose-50 text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
