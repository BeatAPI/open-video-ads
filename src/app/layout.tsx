import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "open-video-ads — Product URL to Native-Audio Video Ad Studio",
  description:
    "Open-source e-commerce video ad generator powered by BeatAPI. Turn any product URL into a 3-act storyboard and native-audio video ad with one BEATAPI_API_KEY.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#FAFAFA] text-[#111827] antialiased selection:bg-[#111827] selection:text-white">
        {children}
      </body>
    </html>
  );
}
