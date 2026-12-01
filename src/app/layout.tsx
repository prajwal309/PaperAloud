import type { Metadata } from "next";
import "./globals.css";
import "katex/dist/katex.min.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { SpeechPlayerProvider } from "@/components/speech-player";

export const metadata: Metadata = {
  title: {
    default: "PaperAloud — Listen to research.",
    template: "%s — PaperAloud",
  },
  applicationName: "PaperAloud",
  description: "PaperAloud helps you discover, read, and listen to scientific research.",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Browser extensions can add body attributes before hydration.
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <SpeechPlayerProvider>
          <SiteHeader />
          {children}
          <SiteFooter />
        </SpeechPlayerProvider>
      </body>
    </html>
  );
}
