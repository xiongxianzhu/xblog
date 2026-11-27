import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { type AppLocale, defaultLocale, locales, SITE_LOCALE_COOKIE_NAME } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const preferred =
    requested && locales.includes(requested as AppLocale)
      ? requested
      : (await cookies()).get(SITE_LOCALE_COOKIE_NAME)?.value;
  const locale = preferred && locales.includes(preferred as AppLocale) ? preferred : defaultLocale;
  return { locale, messages: (await import(`../messages/${locale}.json`)).default };
});
