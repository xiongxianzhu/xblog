import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { SiteChrome } from "@/components/site-chrome";
import { type AppLocale, routing } from "@/i18n/routing";
import { getSiteIconDescriptor } from "@/lib/public-asset-url";
import { jsonLd, resolveSiteUrl, siteUrl } from "@/lib/seo";
import { getCachedSiteTheme, getPublicSiteTheme } from "@/lib/site-theme";

import "../globals.css";
import "../code-highlight.css";

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

export async function generateStaticParams() {
  if (process.env.NODE_ENV === "production") {
    try {
      await getCachedSiteTheme();
    } catch {
      // An offline build can still generate and cache each locale on its first visit.
      return [];
    }
  }
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const [t, theme] = await Promise.all([
    getTranslations({ locale, namespace: "meta" }),
    getPublicSiteTheme(),
  ]);
  const description = theme.site_tagline || t("siteDescription");
  const base = resolveSiteUrl(theme.site_base_url);
  const siteIcon = getSiteIconDescriptor(theme.site_logo_url);
  return {
    metadataBase: new URL(base),
    alternates: { types: { "application/rss+xml": `${base}/rss.xml` } },
    robots: { index: true, follow: true, googleBot: { "max-image-preview": "large", "max-snippet": -1 } },
    title: { default: theme.site_name, template: `%s · ${theme.site_name}` },
    description,
    openGraph: {
      type: "website",
      locale: locale === "zh-TW" ? "zh_TW" : locale === "en" ? "en_US" : "zh_CN",
      siteName: theme.site_name,
      description,
    },
    ...(siteIcon ? { icons: { icon: [siteIcon], shortcut: [siteIcon], apple: [siteIcon] } } : {}),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as AppLocale)) notFound();
  setRequestLocale(locale);
  const [messages, theme] = await Promise.all([getMessages({ locale }), getPublicSiteTheme()]);
  const url = siteUrl(resolveSiteUrl(theme.site_base_url));
  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${url}#website`,
    url,
    name: theme.site_name,
    description: theme.site_tagline,
  };

  return (
    <html lang={locale} className="h-full" suppressHydrationWarning>
      <body className="flex min-h-full min-w-0 flex-col overflow-x-clip" suppressHydrationWarning>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: jsonLd escapes < before embedding site settings. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(website) }} />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <SiteChrome siteTheme={theme}>{children}</SiteChrome>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
