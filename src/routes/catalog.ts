/** 公開面(books.428lab.net): トップ、書籍詳細、ダウンロードコードの入力、表紙・紙面サンプル・サイト画像の配信 */
import { type Context, Hono } from "hono";
import { type AppEnv, nowSec } from "../env";
import { findBook, loadCatalog } from "../lib/catalog";
import { type CodeForm, resolveCode } from "../lib/code";
import { sha256Short } from "../lib/keys";
import { SITE } from "../lib/site";
import { bookPage } from "../views/book";
import { catalogPage } from "../views/catalog";

const app = new Hono<AppEnv>();

/** 旧サイト(Astro)の連番 → いまの本の id。共有済みのリンクや検索結果を生かす(scripts/import-astro.ts の対応表と同じ) */
const OLD_BOOK_IDS: Record<string, string> = { "001": "tbf14", "002": "tbf15", "003": "tbf16", "004": "tbf17", "005": "tbf18" };

/** トップ: メインビジュアル、お知らせ、新作、既刊一覧、ダウンロードコードの入力欄。?code= で入力欄を埋めておける */
app.get("/", async (c) => {
  const books = await loadCatalog(c.env.DB);
  const prefill = c.req.query("code");
  const code: CodeForm = { value: typeof prefill === "string" ? prefill.slice(0, 40) : "", error: null };
  c.header("Cache-Control", prefill ? "private, no-store" : "public, max-age=300");
  return c.html(catalogPage({ books, code, site: SITE }));
});

/** 書籍詳細。id でも slug でも開ける。旧サイトの連番は新しい id へ転送 */
app.get("/book/:id", async (c) => {
  const id = c.req.param("id");
  const moved = OLD_BOOK_IDS[id];
  if (moved) return c.redirect(`/book/${moved}`, 301);
  const books = await loadCatalog(c.env.DB);
  const book = findBook(books, id);
  if (!book) return c.notFound();
  c.header("Cache-Control", "public, max-age=300");
  return c.html(bookPage({ book, others: books.filter((b) => b.id !== book.id) }));
});

/** ダウンロードコードの入力。合えば署名付き URL(/d/...)へ送る。外れはトップを入力つきで返す */
app.post("/code", async (c) => {
  const form = await c.req.parseBody();
  const raw = typeof form.code === "string" ? form.code.slice(0, 40) : "";
  const ip = c.req.header("cf-connecting-ip") ?? "";
  const r = await resolveCode(c.env, raw, ip ? await sha256Short(ip) : null, nowSec());
  if (r.ok) return c.redirect(r.path, 303);
  const books = await loadCatalog(c.env.DB);
  c.header("Cache-Control", "private, no-store");
  const status = r.error === "limit" ? 429 : r.error === "not_found" ? 404 : 400;
  return c.html(catalogPage({ books, code: { value: raw, error: r.error }, site: SITE }), status);
});
app.get("/code", (c) => c.redirect("/#code", 302));

const IMAGE_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}){0,2}$/;
const IMAGE_TYPES: Record<string, string> = {
  png: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", ico: "image/x-icon", gif: "image/gif",
};

/**
 * 公開してよい画像だけを R2 から出す。PDF と同じバケットだが、covers/(表紙)・samples/(紙面サンプル)・site/(ロゴやメインビジュアル)以外には触れない。
 */
async function publicImage(c: Context<AppEnv>, prefix: "covers" | "samples" | "site", key: string): Promise<Response> {
  if (!IMAGE_KEY_RE.test(key) || key.includes("..")) return c.notFound();
  const obj = await c.env.FILES.get(`${prefix}/${key}`);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  const ct = headers.get("Content-Type");
  if (!ct || ct === "application/octet-stream") {
    const ext = key.slice(key.lastIndexOf(".") + 1).toLowerCase();
    headers.set("Content-Type", IMAGE_TYPES[ext] ?? "application/octet-stream");
  }
  headers.set("ETag", obj.httpEtag);
  headers.set("Cache-Control", "public, max-age=86400");
  return new Response(obj.body, { headers });
}

app.get("/covers/:key{.+}", (c) => publicImage(c, "covers", c.req.param("key")));
app.get("/samples/:key{.+}", (c) => publicImage(c, "samples", c.req.param("key")));
app.get("/site/:key{.+}", (c) => publicImage(c, "site", c.req.param("key")));
app.get("/favicon.ico", (c) => publicImage(c, "site", "favicon.ico"));

export default app;
