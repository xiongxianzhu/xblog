"""站点配置读写。"""

from __future__ import annotations

from fastapi import HTTPException
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.site_setting import SiteSetting
from app.schemas.header_link import HeaderLinkSettings
from app.schemas.site_theme import (
    DEFAULT_COPYRIGHT_CONTENT,
    DEFAULT_POSTS_PER_PAGE,
    DEFAULT_SITE_NAME,
    DEFAULT_SITE_TAGLINE,
    MAX_POSTS_PER_PAGE,
    MIN_POSTS_PER_PAGE,
    NAV_ITEMS,
    SiteThemeMode,
    SiteThemePalette,
    SiteThemePublic,
    SiteThemeUpdate,
)
from app.services.uploads import delete_site_logo_file, is_managed_site_logo_url

THEME_MODE_KEY = "site.theme.mode"
THEME_PALETTE_KEY = "site.theme.palette"
SITE_BASE_URL_KEY = "site.base_url"
SITE_NAME_KEY = "site.brand.name"
SITE_TAGLINE_KEY = "site.brand.tagline"
SITE_LOGO_URL_KEY = "site.brand.logo_url"
SITE_ICP_NUMBER_KEY = "site.brand.icp_number"
POSTS_PER_PAGE_KEY = "site.content.posts_per_page"
GITHUB_LINK_ENABLED_KEY = "site.nav.github_enabled"
GITHUB_LINK_URL_KEY = "site.nav.github_url"
ARTICLE_SHARE_ENABLED_KEY = "site.content.article_share_enabled"
COPYRIGHT_ENABLED_KEY = "site.content.copyright_enabled"
COPYRIGHT_CONTENT_KEY = "site.content.copyright_content"
NAV_ORDER_KEY = "site.nav.order"

DEFAULT_MODE: SiteThemeMode = "light"
DEFAULT_PALETTE: SiteThemePalette = "editorial"

ALLOWED_MODES = frozenset({"light", "dark"})
ALLOWED_PALETTES = frozenset({"editorial", "forest", "slate", "ink", "graphite", "ocean", "rose"})


async def _get_value(session: AsyncSession, key: str) -> str | None:
    result = await session.exec(select(SiteSetting).where(SiteSetting.key == key))
    row = result.first()
    return row.value if row else None


async def _get_values(session: AsyncSession, *keys: str) -> dict[str, str]:
    rows = await session.exec(select(SiteSetting.key, SiteSetting.value).where(col(SiteSetting.key).in_(keys)))
    return {key: value for key, value in rows.all()}


async def _set_value(session: AsyncSession, key: str, value: str) -> None:
    result = await session.exec(select(SiteSetting).where(SiteSetting.key == key))
    row = result.first()
    if row is None:
        session.add(SiteSetting(key=key, value=value))
    else:
        row.value = value
    await session.flush()


def _normalize_mode(raw: str | None) -> SiteThemeMode:
    if raw in ALLOWED_MODES:
        return raw  # type: ignore[return-value]
    return DEFAULT_MODE


def _normalize_palette(raw: str | None) -> SiteThemePalette:
    if raw in ALLOWED_PALETTES:
        return raw  # type: ignore[return-value]
    return DEFAULT_PALETTE


def _normalize_posts_per_page(raw: str | None) -> int:
    if raw is None:
        return DEFAULT_POSTS_PER_PAGE
    try:
        value = int(raw.strip())
    except ValueError:
        return DEFAULT_POSTS_PER_PAGE
    return min(MAX_POSTS_PER_PAGE, max(MIN_POSTS_PER_PAGE, value))


async def get_posts_per_page(session: AsyncSession) -> int:
    return _normalize_posts_per_page(await _get_value(session, POSTS_PER_PAGE_KEY))


async def get_site_theme(session: AsyncSession) -> SiteThemePublic:
    values = await _get_values(
        session,
        THEME_MODE_KEY,
        THEME_PALETTE_KEY,
        SITE_NAME_KEY,
        SITE_TAGLINE_KEY,
        SITE_LOGO_URL_KEY,
        SITE_ICP_NUMBER_KEY,
        POSTS_PER_PAGE_KEY,
        COPYRIGHT_ENABLED_KEY,
        COPYRIGHT_CONTENT_KEY,
        NAV_ORDER_KEY,
        SITE_BASE_URL_KEY,
        GITHUB_LINK_ENABLED_KEY,
        GITHUB_LINK_URL_KEY,
        ARTICLE_SHARE_ENABLED_KEY,
    )
    mode = _normalize_mode(values.get(THEME_MODE_KEY))
    palette = _normalize_palette(values.get(THEME_PALETTE_KEY))
    raw_name = values.get(SITE_NAME_KEY)
    site_name = raw_name.strip() if raw_name and raw_name.strip() else DEFAULT_SITE_NAME
    raw_tagline = values.get(SITE_TAGLINE_KEY)
    site_tagline = raw_tagline.strip() if raw_tagline is not None else DEFAULT_SITE_TAGLINE
    raw_logo = values.get(SITE_LOGO_URL_KEY)
    site_logo_url = raw_logo.strip() if raw_logo and raw_logo.strip() else None
    raw_icp = values.get(SITE_ICP_NUMBER_KEY)
    site_icp_number = raw_icp.strip() if raw_icp and raw_icp.strip() else None
    posts_per_page = _normalize_posts_per_page(values.get(POSTS_PER_PAGE_KEY))
    copyright_enabled = values.get(COPYRIGHT_ENABLED_KEY) == "true"
    copyright_content = values.get(COPYRIGHT_CONTENT_KEY)
    stored_nav = (values.get(NAV_ORDER_KEY) or "").split(",")
    nav_order = list(dict.fromkeys([key for key in stored_nav if key in NAV_ITEMS] + list(NAV_ITEMS)))
    return SiteThemePublic(
        nav_order=nav_order,
        mode=mode,
        palette=palette,
        site_name=site_name,
        site_tagline=site_tagline,
        site_logo_url=site_logo_url,
        site_icp_number=site_icp_number,
        posts_per_page=posts_per_page,
        site_base_url=values.get(SITE_BASE_URL_KEY) or "",
        github_link_enabled=values.get(GITHUB_LINK_ENABLED_KEY) == "true",
        github_link_url=values.get(GITHUB_LINK_URL_KEY) or "",
        article_share_enabled=values.get(ARTICLE_SHARE_ENABLED_KEY) == "true",
        copyright_enabled=copyright_enabled,
        copyright_content=copyright_content if copyright_content is not None else DEFAULT_COPYRIGHT_CONTENT,
    )


async def update_site_theme(session: AsyncSession, payload: SiteThemeUpdate) -> SiteThemePublic:
    if payload.site_base_url is not None:
        await _set_value(session, SITE_BASE_URL_KEY, payload.site_base_url)
    if payload.github_link_enabled is not None or payload.github_link_url is not None:
        current = await get_site_theme(session)
        enabled = (
            payload.github_link_enabled if payload.github_link_enabled is not None else current.github_link_enabled
        )
        url = payload.github_link_url if payload.github_link_url is not None else current.github_link_url
        if enabled and not url:
            raise HTTPException(status_code=422, detail="开启 GitHub 入口时，链接不能为空。")
        await _set_value(session, GITHUB_LINK_ENABLED_KEY, "true" if enabled else "false")
        await _set_value(session, GITHUB_LINK_URL_KEY, url)
    if payload.article_share_enabled is not None:
        await _set_value(session, ARTICLE_SHARE_ENABLED_KEY, "true" if payload.article_share_enabled else "false")
    if payload.nav_order is not None:
        if sorted(payload.nav_order) != sorted(NAV_ITEMS):
            raise HTTPException(status_code=422, detail="导航顺序必须完整包含所有菜单项且不能重复。")
        await _set_value(session, NAV_ORDER_KEY, ",".join(payload.nav_order))
    if payload.copyright_enabled is not None or payload.copyright_content is not None:
        current = await get_site_theme(session)
        enabled = payload.copyright_enabled if payload.copyright_enabled is not None else current.copyright_enabled
        content = (
            payload.copyright_content.strip() if payload.copyright_content is not None else current.copyright_content
        )
        if enabled and not content:
            raise HTTPException(status_code=422, detail="开启版权声明时，内容不能为空。")
        await _set_value(session, COPYRIGHT_ENABLED_KEY, "true" if enabled else "false")
        await _set_value(session, COPYRIGHT_CONTENT_KEY, content)
    if payload.mode is not None:
        await _set_value(session, THEME_MODE_KEY, payload.mode)
    if payload.palette is not None:
        await _set_value(session, THEME_PALETTE_KEY, payload.palette)
    if payload.site_name is not None:
        await _set_value(session, SITE_NAME_KEY, payload.site_name.strip())
    if payload.site_tagline is not None:
        await _set_value(session, SITE_TAGLINE_KEY, payload.site_tagline.strip())
    if payload.site_logo_url is not None:
        current = await get_site_theme(session)
        logo = payload.site_logo_url.strip()
        if current.site_logo_url and current.site_logo_url != logo and is_managed_site_logo_url(current.site_logo_url):
            delete_site_logo_file(current.site_logo_url)
        await _set_value(session, SITE_LOGO_URL_KEY, logo)
    if payload.site_icp_number is not None:
        icp = payload.site_icp_number.strip()
        await _set_value(session, SITE_ICP_NUMBER_KEY, icp)
    if payload.posts_per_page is not None:
        await _set_value(session, POSTS_PER_PAGE_KEY, str(payload.posts_per_page))
    await session.commit()
    return await get_site_theme(session)


async def get_header_link(session: AsyncSession) -> HeaderLinkSettings:
    values = await _get_values(session, "admin.header_link.enabled", "admin.header_link.name", "admin.header_link.url")
    enabled = values.get("admin.header_link.enabled")
    name = values.get("admin.header_link.name")
    url = values.get("admin.header_link.url")
    return HeaderLinkSettings(
        enabled=enabled != "false",
        name=name if name is not None else "公开站",
        url=url if url is not None else "/",
    )


async def update_header_link(session: AsyncSession, payload: HeaderLinkSettings) -> HeaderLinkSettings:
    await _set_value(session, "admin.header_link.enabled", "true" if payload.enabled else "false")
    await _set_value(session, "admin.header_link.name", payload.name)
    await _set_value(session, "admin.header_link.url", payload.url)
    await session.commit()
    return await get_header_link(session)
