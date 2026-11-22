import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { seedCatalog } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

async function post(path: string, body: unknown) {
  return app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
}

type Created = {
  purchase_id: string;
  total_jpy: number;
  duplicate: boolean;
  ticket: { token: string; code: string; exp: number; url: string; qr_svg: string } | null;
};

describe("POST /admin/api/purchases", () => {
  it("電子版を含む購入は券を作り、その URL で購入者ページが開く", async () => {
    const res = await post("/admin/api/purchases", {
      event_id: "ev1",
      payment_method: "paypay",
      items: [
        { variant_id: "tbf21-ebook", quantity: 1 },
        { variant_id: "tbf20-paper", quantity: 2 },
      ],
      client_id: "c-1",
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as Created;
    expect(data.total_jpy).toBe(1000 + 2000);
    expect(data.ticket).not.toBeNull();
    // 末尾の b= は買った電子版の本(紙で買った tbf20 は載らない)
    expect(data.ticket!.url).toMatch(/^http:\/\/localhost\/d\/[a-z2-9]{10}\?exp=\d+&k=1&sig=[A-Za-z0-9_-]{22}&b=tbf21$/);
    expect(data.ticket!.code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(data.ticket!.qr_svg).toContain("<svg");

    const page = await app.request(new URL(data.ticket!.url).pathname + new URL(data.ticket!.url).search, { method: "GET" }, env);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("未来を掴め");
    expect(html).not.toContain("More 分散型SNS"); // 紙で買った本は落とせない

    const row = await env.DB.prepare("SELECT exp, created_at FROM tokens WHERE id = ?1").bind(data.ticket!.token).first<{ exp: number; created_at: number }>();
    expect(row!.exp - row!.created_at).toBe(365 * 86400);
  });

  it("紙だけの購入は券を作らない", async () => {
    const res = await post("/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-paper", quantity: 1 }] });
    expect(res.status).toBe(201);
    const data = (await res.json()) as Created;
    expect(data.total_jpy).toBe(1500);
    expect(data.ticket).toBeNull();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM tokens").first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it("同じ client_id の再送は同じ購入を返す", async () => {
    const body = { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-ebook", quantity: 1 }], client_id: "same" };
    const a = (await (await post("/admin/api/purchases", body)).json()) as Created;
    const res = await post("/admin/api/purchases", body);
    expect(res.status).toBe(200);
    const b = (await res.json()) as Created;
    expect(b.purchase_id).toBe(a.purchase_id);
    expect(b.duplicate).toBe(true);
    expect(b.ticket!.url).toBe(a.ticket!.url);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases").first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it("価格未定・未知の品目・不正な数量・不正な決済手段は弾く", async () => {
    expect((await post("/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-set", quantity: 1 }] })).status).toBe(400);
    expect((await post("/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "nope", quantity: 1 }] })).status).toBe(404);
    expect((await post("/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-paper", quantity: 0 }] })).status).toBe(400);
    expect((await post("/admin/api/purchases", { event_id: "ev1", payment_method: "card", items: [{ variant_id: "tbf21-paper", quantity: 1 }] })).status).toBe(400);
    expect((await post("/admin/api/purchases", { event_id: "nope", payment_method: "cash", items: [{ variant_id: "tbf21-paper", quantity: 1 }] })).status).toBe(404);
    expect((await post("/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [] })).status).toBe(400);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases").first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it("取り消すと券が失効し、購入者ページは 410 になる", async () => {
    const data = (await (
      await post("/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-ebook", quantity: 1 }] })
    ).json()) as Created;
    const u = new URL(data.ticket!.url);
    expect((await app.request(u.pathname + u.search, { method: "GET" }, env)).status).toBe(200);

    const v = await post(`/admin/api/purchases/${data.purchase_id}/void`, { reason: "数量ミス" });
    expect(v.status).toBe(200);
    expect((await app.request(u.pathname + u.search, { method: "GET" }, env)).status).toBe(410);

    const p = await env.DB.prepare("SELECT voided_at, note FROM purchases WHERE id = ?1").bind(data.purchase_id).first<{ voided_at: number; note: string }>();
    expect(p!.voided_at).toBeGreaterThan(0);
    expect(p!.note).toContain("数量ミス");
  });
});

describe("GET /admin/api/catalog", () => {
  it("本とバリアントとイベントを返す", async () => {
    const res = await app.request("/admin/api/catalog", { method: "GET" }, env);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { events: unknown[]; books: { id: string; variants: { kind: string; price_jpy: number | null }[] }[]; default_event_id: string };
    expect(data.events).toHaveLength(1);
    expect(data.default_event_id).toBe("ev1");
    expect(data.books.map((b) => b.id)).toEqual(["tbf21", "tbf20"]);
    expect(data.books[0]!.variants.map((v) => v.kind)).toEqual(["paper", "ebook", "set"]);
  });
});
