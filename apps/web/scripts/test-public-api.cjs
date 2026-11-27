const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { transformSync } = require("esbuild");
const calls = [];
let total = 137;
let failed = false;
let retries = 0;
function load(file, mocks = {}) {
  const module = { exports: {} };
  const code = transformSync(fs.readFileSync(file, "utf8"), {
    loader: "ts",
    format: "cjs",
    target: "es2022",
  }).code;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require(name) {
      if (name in mocks) return mocks[name];
      throw new Error(name);
    },
    URL,
    AbortSignal,
    process: { env: { BACKEND_URL: "http://api.test", NODE_ENV: "production" } },
    fetch: async (url, options) => {
      if (failed) throw new Error("Upstream unavailable");
      const request = new URL(url);
      const page = Number(request.searchParams.get("page"));
      const size = Number(request.searchParams.get("page_size"));
      assert(size > 0 && size <= 50);
      assert(options.signal instanceof AbortSignal);
      calls.push(page);
      const start = (page - 1) * size;
      const items = Array.from({ length: Math.min(size, total - start) }, (_, index) => ({
        id: start + index + 1,
      }));
      return new Response(
        JSON.stringify({ code: 0, msg: "ok", data: { items, total, page, page_size: size } }),
        { headers: { "content-type": "application/json" } },
      );
    },
  });
  return module.exports;
}
const api = load("lib/api.ts", {
  "@/lib/public-fetch": load("lib/public-fetch.ts"),
  "@/lib/public-cache": {
    markPublicApiUnavailable: async () => {
      retries++;
    },
  },
});
(async () => {
  assert.equal((await api.listPostsForFeed(0)).length, 0);
  assert.equal(calls.length, 0);
  let posts = await api.listPostsForFeed(100);
  assert.deepEqual(calls, [1, 2]);
  assert.equal(posts.length, 100);
  assert.equal(posts[99].id, 100);
  calls.length = 0;
  posts = await api.listPostsForFeed(200);
  assert.deepEqual(calls, [1, 2, 3]);
  assert.equal(posts.length, 137);
  assert.equal(posts[136].id, 137);
  total = 237;
  calls.length = 0;
  posts = await api.listPublishedPostsForSitemap();
  assert.equal(posts.length, 237);
  assert.deepEqual(calls, [1, 2, 3, 4, 5]);
  failed = true;
  assert.equal((await api.listPosts(1, 5)).items.length, 0);
  assert.equal(retries, 1);
  console.log("Public API: feed pagination, order, bounds and request timeout passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
