/** 公開面: トップ(カタログは第 4 段階)と表紙の配信 */
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { type CatalogBook, catalogPage } from "../views/catalog";

const app = new Hono<AppEnv>();

type BookRow = {
  id: string; slug: string; title: string; subtitle: string | null; event_label: string | null; published_on: string | null;
  cover_key: string | null; description: string | null; market_url: string | null; booth_url: string | null;
};
type VariantRow = { book_id: string; kind: "paper" | "ebook" | "set"; price_jpy: number | null };

app.get("/", async (c) => {
  const [books, variants] = await Promise.all([
    c.env.DB.prepare(
      "SELECT id, slug, title, subtitle, event_label, published_on, cover_key, description, market_url, booth_url FROM books WHERE is_active = 1 ORDER BY sort DESC, id",
    ).all<BookRow>(),
    c.env.DB.prepare("SELECT book_id, kind, price_jpy FROM variants WHERE is_active = 1").all<VariantRow>(),
  ]);
  const prices = new Map<string, CatalogBook["prices"]>();
  for (const v of variants.results) {
    const p = prices.get(v.book_id) ?? { paper: null, ebook: null, set: null };
    p[v.kind] = v.price_jpy;
    prices.set(v.book_id, p);
  }
  const list: CatalogBook[] = books.results.map((b) => ({ ...b, prices: prices.get(b.id) ?? { paper: null, ebook: null, set: null } }));
  c.header("Cache-Control", "public, max-age=300");
  return c.html(catalogPage(list));
});

const COVER_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}){0,2}$/;

/** 表紙だけは公開する。PDF と同じバケットだが、prefix covers/ 以外には触れない */
app.get("/covers/:key{.+}", async (c) => {
  const key = c.req.param("key");
  if (!COVER_KEY_RE.test(key) || key.includes("..")) return c.notFound();
  const obj = await c.env.FILES.get(`covers/${key}`);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.get("Content-Type") || headers.get("Content-Type") === "application/octet-stream") {
    headers.set("Content-Type", key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "image/jpeg");
  }
  headers.set("ETag", obj.httpEtag);
  headers.set("Cache-Control", "public, max-age=86400");
  return new Response(obj.body, { headers });
});

export default app;
