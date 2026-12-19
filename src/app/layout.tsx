import type { Metadata } from "next";
import { Inter, Literata } from "next/font/google";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { localeBootstrapScript } from "@/i18n/locale-bootstrap";
import { localeCookieName, locales } from "@/i18n/routing";
import { preferredLocale } from "@/i18n/settings";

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

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const migrateLegacy = !(await preferredLocale(await headers()));
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${inter.variable} ${literata.variable}`}
    >
      <head>
        {
          <script
            // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed preference migration code with JSON-escaped build-time configuration
            dangerouslySetInnerHTML={{
              __html: localeBootstrapScript({
                cookieName: localeCookieName,
                locales,
                serverLocale: locale,
                legacyKey: "lang",
                allowLegacy: migrateLegacy,
              }),
            }}
          />
        }
      </head>
      <body className="antialiased">
        <NextIntlClientProvider>
          <AppProviders>{children}</AppProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
