"""公开文章 API。"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func
from sqlmodel import col, select

from app.api.deps import SessionDep
from app.models.post import Post, PostTag, Tag
from app.schemas.post import PaginatedPostSummaries, PostPublic, PostSummary, TagCloudItem
from app.services.posts import PUBLIC_POST_LIST_ORDER, PUBLIC_POST_SUMMARY_SELECT, to_post_public, to_post_summaries
from app.services.site_settings import get_posts_per_page

router = APIRouter()


@router.get("/posts", response_model=PaginatedPostSummaries)
async def list_posts(
    session: SessionDep,
    page: int = Query(default=1, ge=1),
    page_size: int | None = Query(default=None, ge=1, le=50),
) -> PaginatedPostSummaries:
    effective_page_size = page_size if page_size is not None else await get_posts_per_page(session)
    total_result = await session.exec(select(func.count()).select_from(Post).where(Post.status == "published"))
    total = int(total_result.one())
    offset = (page - 1) * effective_page_size
    stmt = (
        PUBLIC_POST_SUMMARY_SELECT.where(Post.status == "published")
        .order_by(*PUBLIC_POST_LIST_ORDER)
        .offset(offset)
        .limit(effective_page_size)
    )
    result = await session.exec(stmt)
    posts = list(result.all())
    return PaginatedPostSummaries(
        items=await to_post_summaries(session, posts),
        total=total,
        page=page,
        page_size=effective_page_size,
    )


@router.get("/posts/{slug}", response_model=PostPublic)
async def get_post(session: SessionDep, slug: str) -> PostPublic:
    result = await session.exec(select(Post).where(Post.slug == slug, Post.status == "published"))
    post = result.first()
    if post is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Post not found")
    return await to_post_public(session, post)


@router.get("/tags", response_model=list[TagCloudItem])
async def list_tags(session: SessionDep) -> list[TagCloudItem]:
    post_count = func.count(col(Post.id))
    result = await session.exec(
        select(Tag, post_count)
        .join(PostTag, col(PostTag.tag_id) == col(Tag.id))
        .join(Post, col(Post.id) == col(PostTag.post_id))
        .where(Post.status == "published")
        .group_by(col(Tag.id), col(Tag.name), col(Tag.slug))
        .order_by(post_count.desc(), col(Tag.name), col(Tag.slug))
    )
    return [TagCloudItem(id=tag.id or 0, name=tag.name, slug=tag.slug, post_count=count) for tag, count in result.all()]


@router.get("/tags/{slug}/posts", response_model=list[PostSummary])
async def list_posts_by_tag(
    session: SessionDep,
    slug: str,
    page: int = Query(default=1, ge=1),
    page_size: int | None = Query(default=None, ge=1, le=50),
) -> list[PostSummary]:
    tag_result = await session.exec(select(Tag).where(Tag.slug == slug))
    if tag_result.first() is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    effective_page_size = page_size if page_size is not None else await get_posts_per_page(session)
    offset = (page - 1) * effective_page_size
    stmt = (
        PUBLIC_POST_SUMMARY_SELECT.join(PostTag, col(PostTag.post_id) == col(Post.id))
        .join(Tag, col(Tag.id) == col(PostTag.tag_id))
        .where(Post.status == "published", Tag.slug == slug)
        .order_by(*PUBLIC_POST_LIST_ORDER)
        .offset(offset)
        .limit(effective_page_size)
    )
    result = await session.exec(stmt)
    posts = list(result.all())
    return await to_post_summaries(session, posts)
