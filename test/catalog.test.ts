import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { seedCatalog } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
  await env.DB.prepare("UPDATE books SET detail_json = ?1 WHERE id = 'tbf21'")
    .bind(JSON.stringify({ long_description: "一段落目\n二段落目", toc: [{ section: "第 1 章", items: ["はじめに"] }], samples: 2 }))
    .run();
});

async function get(path: string) {
  return app.request(path, { method: "GET" }, env);
}

describe("公開面", () => {
  it("トップに本の一覧とダウンロードコードの入力欄がある", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("未来を掴め");
    expect(body).toContain("More 分散型SNS");
    expect(body).toContain('id="code"');
    expect(body).toContain('name="code"');
    expect(body).toContain('action="/code"');
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
  });

  it("書籍詳細は id でも slug でも開け、detail_json の内容とサンプル画像が出る", async () => {
    const res = await get("/book/tbf21");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("未来を掴め");
    expect(body).toContain("二段落目");
    expect(body).toContain("第 1 章");
    expect(body).toContain("/samples/tbf21/2.webp");
    expect((await get("/book/tbf21")).status).toBe(200);
    expect((await get("/book/nothing")).status).toBe(404);
  });

  it("壊れた detail_json でも落ちない", async () => {
    await env.DB.prepare("UPDATE books SET detail_json = 'not json' WHERE id = 'tbf21'").run();
    expect((await get("/book/tbf21")).status).toBe(200);
  });

  it("表紙とサンプルは R2 の決まった prefix からだけ出す", async () => {
    await env.FILES.put("samples/tbf21/1.webp", new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: "image/webp" } });
    await env.FILES.put("pdf/secret.webp", new Uint8Array([9]));
    const ok = await get("/samples/tbf21/1.webp");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/webp");
    expect((await get("/samples/../pdf/secret.webp")).status).toBe(404);
    expect((await get("/covers/nope.png")).status).toBe(404);
  });
});

describe("旧サイトとの互換", () => {
  it("旧サイトの連番 URL は新しい id へ 301 で転送する(末尾スラッシュ付きも)", async () => {
    const r1 = await get("/book/005");
    expect(r1.status).toBe(301);
    expect(r1.headers.get("location")).toBe("/book/tbf18");
    const r2 = await get("/book/001/");
    expect(r2.status).toBe(301);
    expect(r2.headers.get("location")).toBe("/book/tbf14");
  });

  it("ロゴなどのサイト画像と favicon は R2 の site/ から出す", async () => {
    await env.FILES.put("site/logo.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>", { httpMetadata: { contentType: "image/svg+xml" } });
    await env.FILES.put("site/favicon.ico", new Uint8Array([0, 0, 1, 0]));
    const r = await get("/site/logo.svg");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/svg+xml");
    const f = await get("/favicon.ico");
    expect(f.status).toBe(200);
    expect(f.headers.get("content-type")).toBe("image/x-icon");
    expect((await get("/site/nope.svg")).status).toBe(404);
  });
});

describe("アセット配信", () => {
  it("/assets から CSS と JS が出て、ETag が合えば 304", async () => {
    const r = await get("/assets/site.css");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/css");
    const etag = r.headers.get("etag")!;
    expect(etag).toMatch(/^"[0-9a-f]{8}"$/);
    const again = await app.request("/assets/site.css", { method: "GET", headers: { "if-none-match": etag } }, env);
    expect(again.status).toBe(304);
    expect((await get("/assets/swiper.js")).status).toBe(200);
    expect((await get("/assets/site.js")).status).toBe(200);
    expect((await get("/assets/nope.js")).status).toBe(404);
  });
});
