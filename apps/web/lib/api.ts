import { markPublicApiUnavailable } from "@/lib/public-cache";
import { ApiError, fetchPublic as requestPublic } from "@/lib/public-fetch";
import type { SitePublicTheme } from "@/lib/themes";
import type {
  FriendLinkPublic,
  PagePublic,
  PaginatedPostList,
  PostPublic,
  PostSummary,
  TagCloudItem,
} from "@/lib/types";

export type { SitePublicTheme };

/** A failed upstream read should not turn an error page or an empty list into an hourly snapshot. */
async function fetchPublic<T>(path: string, params?: Record<string, string | number | undefined>) {
  try {
    return await requestPublic<T>(path, params);
  } catch (error) {
    if (process.env.NODE_ENV === "production" && !(error instanceof ApiError && error.status === 404)) {
      await markPublicApiUnavailable();
    }
    throw error;
  }
}

/** 构建阶段 API 不可用时返回 fallback，避免 `next build` 失败。 */
export async function fetchPublicSafe<T>(
  path: string,
  fallback: T,
  params?: Record<string, string | number | undefined>,
): Promise<T> {
  try {
    return await fetchPublic<T>(path, params);
  } catch {
    return fallback;
  }
}

function normalizePostList(
  data: PaginatedPostList | PostSummary[],
  page: number,
  pageSize?: number,
): PaginatedPostList {
  if (Array.isArray(data)) {
    const effectivePageSize = pageSize ?? 10;
    const hasMore = data.length === effectivePageSize;
    return {
      items: data,
      total: hasMore ? page * effectivePageSize + 1 : (page - 1) * effectivePageSize + data.length,
      page,
      page_size: effectivePageSize,
    };
  }

  return {
    items: data.items ?? [],
    total: data.total ?? 0,
    page: data.page ?? page,
    page_size: data.page_size ?? pageSize ?? 10,
  };
}

export async function listPosts(page = 1, pageSize?: number): Promise<PaginatedPostList> {
  const params: Record<string, string | number | undefined> = { page };
  if (pageSize !== undefined) {
    params.page_size = pageSize;
  }
  const fallbackPageSize = pageSize ?? 10;
  const data = await fetchPublicSafe<PaginatedPostList | PostSummary[]>(
    "/public/posts",
    { items: [], total: 0, page, page_size: fallbackPageSize },
    params,
  );
  return normalizePostList(data, page, fallbackPageSize);
}

export function getPost(slug: string) {
  return fetchPublic<PostPublic>(`/public/posts/${slug}`);
}

export function listTags() {
  return fetchPublic<TagCloudItem[]>("/public/tags");
}

export function listPostsByTag(slug: string, page = 1, pageSize = 10) {
  return fetchPublic<PostSummary[]>(`/public/tags/${encodeURIComponent(slug)}/posts`, {
    page,
    page_size: pageSize,
  });
}

export function getPage(slug: string) {
  return fetchPublic<PagePublic>(`/public/pages/${slug}`);
}

export function listLinks() {
  return fetchPublicSafe<FriendLinkPublic[]>("/public/links", []);
}

/** Feed endpoints request multiple valid pages instead of exceeding the API's 50-item limit. */
export async function listPostsForFeed(limit: number): Promise<PostSummary[]> {
  const pageSize = Math.min(50, limit);
  if (pageSize <= 0) return [];
  const first = await listPosts(1, pageSize);
  const pageCount = Math.ceil(Math.min(first.total, limit) / pageSize);
  const remaining = await Promise.all(
    Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => listPosts(index + 2, pageSize)),
  );
  return [first, ...remaining].flatMap((page) => page.items).slice(0, limit);
}

/** Do not publish an empty discovery feed on upstream failure. */
export async function listPublishedPostsForSitemap(): Promise<PostSummary[]> {
  const posts: PostSummary[] = [];
  let page = 1;
  let total = 0;
  do {
    const batch = await fetchPublic<PaginatedPostList>("/public/posts", { page, page_size: 50 });
    total = batch.total;
    if (!batch.items.length && posts.length < total) throw new Error("Incomplete sitemap feed");
    posts.push(...batch.items);
    page += 1;
  } while (posts.length < total);
  return posts;
}
