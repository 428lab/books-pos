/** 公開面の静的アセット。ビルド済み CSS・クライアント JS・同梱ライブラリを Worker から配信する */
import { Hono } from "hono";
import siteJs from "../client/site.client.js";
import siteCss from "../client/site.css";
import swiperCss from "../client/vendor/swiper.vendor.css";
import swiperJs from "../client/vendor/swiper.vendor.js";
import type { AppEnv } from "../env";

type Asset = { body: string; type: string; etag: string };

/** 内容から短いハッシュを作って ETag にする(FNV-1a) */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const ASSETS: Record<string, Asset> = Object.fromEntries(
  (
    [
      ["site.css", siteCss, "text/css; charset=utf-8"],
      ["site.js", siteJs, "text/javascript; charset=utf-8"],
      ["swiper.css", swiperCss, "text/css; charset=utf-8"],
      ["swiper.js", swiperJs, "text/javascript; charset=utf-8"],
    ] as const
  ).map(([name, body, type]) => [name, { body, type, etag: `"${hash(body)}"` }]),
);

/** テンプレートから参照するときに使う。内容が変わればクエリも変わるのでキャッシュが残らない */
export function assetUrl(name: keyof typeof ASSETS | string): string {
  const a = ASSETS[name];
  return a ? `/assets/${name}?v=${a.etag.replace(/"/g, "")}` : `/assets/${name}`;
}

const app = new Hono<AppEnv>();

app.get("/:name", (c) => {
  const a = ASSETS[c.req.param("name")];
  if (!a) return c.notFound();
  if (c.req.header("if-none-match") === a.etag) return new Response(null, { status: 304 });
  return new Response(a.body, {
    headers: { "Content-Type": a.type, ETag: a.etag, "Cache-Control": "public, max-age=86400" },
  });
});

export default app;
