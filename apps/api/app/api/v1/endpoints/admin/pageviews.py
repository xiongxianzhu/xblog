"""管理端访问统计 API。"""

from __future__ import annotations

from fastapi import APIRouter
from sqlmodel import col, func, select

from app.api.deps import CurrentUserDep, SessionDep
from app.models.page_view import PageView
from app.schemas.page_view import PageViewStats, PageViewSummary

router = APIRouter()


@router.get("/pageviews", response_model=list[PageViewStats])
async def page_view_stats(session: SessionDep, _: CurrentUserDep) -> list[PageViewStats]:
    stmt = (
        select(col(PageView.path), func.count(col(PageView.id)).label("count"))
        .group_by(PageView.path)
        .order_by(func.count(col(PageView.id)).desc())
    )
    result = await session.exec(stmt)
    return [PageViewStats(path=row[0], count=row[1]) for row in result.all()]


@router.get("/pageviews/summary", response_model=PageViewSummary)
async def page_view_summary(session: SessionDep, _: CurrentUserDep) -> PageViewSummary:
    result = await session.exec(select(func.count(), func.count(col(PageView.path).distinct())).select_from(PageView))
    total, distinct_paths = result.one()
    return PageViewSummary(total=total, distinct_paths=distinct_paths)
