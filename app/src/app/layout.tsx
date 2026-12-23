import type { Metadata } from "next";
import "./globals.css";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { AuthProvider } from "@/context/auth-context";

export const metadata: Metadata = {
  title: "BidLive · Live AI-powered auctions",
  description: "Real-time auctions with AI listings, a live AI auctioneer and fraud monitoring.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <AuthProvider>
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </AuthProvider>
      </body>
    </html>
  );
}
