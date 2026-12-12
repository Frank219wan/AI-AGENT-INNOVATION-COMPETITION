import type { Metadata } from "next";
import { I18nProvider } from "@/lib/i18n/context";
import { getRequestLocale, getServerT } from "@/lib/i18n/server";
import { htmlLang } from "@/lib/i18n/translate";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return {
    title: "ParcelFlow AI",
    description: t(
      "One campus parcel queue with AI agents for students and staff.",
    ),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getRequestLocale();
  return (
    <html lang={htmlLang(locale)}>
      <body>
        <I18nProvider initialLocale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
