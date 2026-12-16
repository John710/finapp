import type { Metadata } from "next";
import { Inter, Literata } from "next/font/google";
import type { ReactNode } from "react";
import { FooterAdapter } from "@/components/layout/account-controls";
import { AppProviders } from "@/components/providers/app-providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter", display: "swap" });
const literata = Literata({
  subsets: ["latin", "cyrillic"],
  variable: "--font-literata",
  display: "swap",
});

export const metadata: Metadata = {
  title: "FinApp",
  description: "Self-hosted personal finance",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning className={`${inter.variable} ${literata.variable}`}>
      <body className="antialiased">
        <AppProviders>
          <div className="flex min-h-dvh flex-col">
            {children}
            <FooterAdapter />
          </div>
        </AppProviders>
      </body>
    </html>
  );
}
