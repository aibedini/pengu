import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk, Vazirmatn } from "next/font/google";

import { BottomNav } from "@/components/layout/bottom-nav";
import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

// Persian text. Space Grotesk and Inter have no Persian letters, so the browser
// falls through to Vazirmatn for every Persian word (see --font-* in globals.css).
const vazirmatn = Vazirmatn({
  variable: "--font-vazirmatn",
  subsets: ["arabic", "latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PENGU",
  description: "شهر پنگوئن‌های مافیایی. مخفیگاهت رو بساز، محله‌ت رو نگه دار، نصفه‌شب بجنگ.",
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
      lang="fa"
      dir="rtl"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${inter.variable} ${vazirmatn.variable} h-full antialiased`}
    >
      <body className="flex min-h-dvh flex-col bg-background font-sans text-text-primary">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-24">
          {children}
        </div>
        <BottomNav />
        <Toaster />
      </body>
    </html>
  );
}
