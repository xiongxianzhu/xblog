import { unstable_cache } from "next/cache";

// Next uses the shortest cache lifetime encountered while rendering a page.
export const markPublicApiUnavailable = unstable_cache(async () => null, ["public-api-unavailable"], {
  revalidate: 5,
});
