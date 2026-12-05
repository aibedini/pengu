import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";

import { BottomNav } from "@/components/layout/bottom-nav";
import { PlayerTopNav } from "@/components/layout/player-top-nav";
import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PENGU",
  description: "Underground penguin battles. Fight at midnight.",
  applicationName: "PENGU",
};

export const viewport: Viewport = {
  themeColor: "#05080e",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${inter.variable} h-full antialiased`}
    >
      <body className="flex min-h-dvh flex-col bg-background font-sans text-text-primary">
        <PlayerTopNav />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-24">
          {children}
        </div>
        <BottomNav />
        <Toaster />
      </body>
    </html>
  );
}
