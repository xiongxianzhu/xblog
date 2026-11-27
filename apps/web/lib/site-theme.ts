import { unstable_cache } from "next/cache";
import { cache } from "react";

import { markPublicApiUnavailable } from "@/lib/public-cache";

import {
  DEFAULT_SITE_THEME,
  isSitePaletteId,
  type SitePaletteId,
  type SitePublicColorMode,
  type SitePublicTheme,
} from "@/lib/themes";

const API_PREFIX = "/api/v1";

function getServerOrigin(): string {
  return process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10242";
}

function normalizeTheme(raw: Partial<SitePublicTheme> | null | undefined): SitePublicTheme {
  const mode: SitePublicColorMode = raw?.mode === "dark" ? "dark" : "light";
  const palette: SitePaletteId =
    typeof raw?.palette === "string" && isSitePaletteId(raw.palette)
      ? raw.palette
      : DEFAULT_SITE_THEME.palette;
  const site_name =
    typeof raw?.site_name === "string" && raw.site_name.trim()
      ? raw.site_name.trim()
      : DEFAULT_SITE_THEME.site_name;
  const site_tagline =
    typeof raw?.site_tagline === "string" ? raw.site_tagline.trim() : DEFAULT_SITE_THEME.site_tagline;
  const site_logo_url =
    typeof raw?.site_logo_url === "string" && raw.site_logo_url.trim() ? raw.site_logo_url.trim() : null;
  const site_icp_number =
    typeof raw?.site_icp_number === "string" && raw.site_icp_number.trim()
      ? raw.site_icp_number.trim()
      : null;
  const posts_per_page =
    typeof raw?.posts_per_page === "number" && Number.isFinite(raw.posts_per_page)
      ? Math.min(50, Math.max(5, Math.round(raw.posts_per_page)))
      : DEFAULT_SITE_THEME.posts_per_page;
  return {
    mode,
    palette,
    site_name,
    site_tagline,
    site_logo_url,
    site_icp_number,
    nav_order: Array.isArray(raw?.nav_order) ? raw.nav_order : undefined,
    posts_per_page,
    site_base_url: typeof raw?.site_base_url === "string" ? raw.site_base_url : "",
    github_link_enabled: raw?.github_link_enabled === true,
    github_link_url: typeof raw?.github_link_url === "string" ? raw.github_link_url : "",
    article_share_enabled: raw?.article_share_enabled === true,
    copyright_enabled: raw?.copyright_enabled === true,
    copyright_content:
      typeof raw?.copyright_content === "string"
        ? raw.copyright_content
        : DEFAULT_SITE_THEME.copyright_content,
  };
}

async function fetchSiteThemeFromApi(): Promise<SitePublicTheme> {
  const url = new URL(`${API_PREFIX}/public/site-theme`, getServerOrigin()).toString();
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`site-theme ${response.status}`);
  }
  const body = (await response.json()) as
    | Partial<SitePublicTheme>
    | { code?: number; msg?: string; data?: Partial<SitePublicTheme> };
  const data =
    body && typeof body === "object" && "code" in body && "data" in body
      ? (body as { data: Partial<SitePublicTheme> }).data
      : body;
  return normalizeTheme(data as Partial<SitePublicTheme>);
}

export const SITE_THEME_CACHE_TAG = "site-theme";

export const getCachedSiteTheme = unstable_cache(fetchSiteThemeFromApi, ["public-site-theme-v9"], {
  tags: [SITE_THEME_CACHE_TAG],
  revalidate: 3600,
});

/** 同一次渲染的布局与 SEO 共用一次读取，生产环境另按 tag 缓存成功结果。 */
export const getPublicSiteTheme = cache(async (): Promise<SitePublicTheme> => {
  try {
    return await (process.env.NODE_ENV === "development" ? fetchSiteThemeFromApi() : getCachedSiteTheme());
  } catch {
    if (process.env.NODE_ENV === "production") await markPublicApiUnavailable();
    return DEFAULT_SITE_THEME;
  }
});
