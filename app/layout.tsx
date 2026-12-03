import type { Metadata, Viewport } from "next";
import { Archivo, Inter_Tight, JetBrains_Mono } from "next/font/google";

import { siteUrl } from "@/lib/config";

import "./globals.css";

const display = Archivo({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const body = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Derby — one prompt, three free minds",
  description:
    "A zero-cost LLM chat that races free models side by side, then lets you continue with the winner.",
  openGraph: {
    title: "Derby — one prompt, three free minds",
    description:
      "Race three free models on the same prompt. Pick the best answer. Keep chatting for free.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Derby — one prompt, three free minds",
    description:
      "Race free models side by side. Pick the winner. Keep chatting.",
  },
};

export const viewport: Viewport = {
  themeColor: "#05060d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} ${mono.variable}`}>
        {children}
      </body>
    </html>
  );
}
