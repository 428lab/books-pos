import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { seedCatalog } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

async function buy(items: { variant_id: string; quantity: number }[], payment_method = "cash") {
  const res = await app.request("/admin/api/purchases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event_id: "ev1", payment_method, items }) }, env);
  expect(res.status).toBe(201);
  return (await res.json()) as { purchase_id: string };
}

describe("集計 /admin/report", () => {
  it("決済手段別・商品別の合計を出し、取り消しは除く", async () => {
    await buy([{ variant_id: "tbf21-set", quantity: 2 }], "cash"); // 3000
    await buy([{ variant_id: "tbf21-ebook", quantity: 1 }, { variant_id: "tbf20-ebook", quantity: 1 }], "paypay"); // 1500
    const voided = await buy([{ variant_id: "tbf20-ebook", quantity: 1 }], "cash"); // 500 → 取り消し
    await app.request(`/admin/api/purchases/${voided.purchase_id}/void`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, env);

    const res = await app.request("/admin/report?event=ev1", { method: "GET" }, env);
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("¥4,500");
    expect(page).toContain("/ 2 件");
    expect(page).toMatch(/現金<\/td><td class="num">1<\/td><td class="num">¥3,000/);
    expect(page).toMatch(/PayPay<\/td><td class="num">1<\/td><td class="num">¥1,500/);
    expect(page).toMatch(/未来を掴め<\/td><td>紙\+電子<\/td><td class="num">2<\/td><td class="num">¥3,000/);
    expect(page).toContain("取り消し 1 件");
    expect(page).toContain("券の発行 3 枚"); // 取り消した購入の券も発行数には入る
  });

  it("CSV は購入 1 品目 1 行、BOM 付き、取り消しに印", async () => {
    await buy([{ variant_id: "tbf21-set", quantity: 1 }, { variant_id: "tbf21-ebook", quantity: 1 }], "cash");
    const voided = await buy([{ variant_id: "tbf20-ebook", quantity: 1 }], "other");
    await app.request(`/admin/api/purchases/${voided.purchase_id}/void`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, env);

    const res = await app.request("/admin/report.csv?event=ev1", { method: "GET" }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain('filename="sales-ev1.csv"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // BOM
    const text = new TextDecoder().decode(bytes); // TextDecoder は BOM を落とす
    const rows = text.split("\r\n").filter(Boolean);
    expect(rows).toHaveLength(4); // ヘッダ + 3 品目
    expect(rows[0]).toBe("購入ID,日時,イベント,決済手段,本,種類,数量,単価,金額,取り消し");
    expect(rows[1]).toMatch(/^[a-z2-9]{10},\d{4}\/\d{2}\/\d{2} \d{2}:\d{2},テストイベント,現金,未来を掴め,紙\+電子,1,1500,1500,$/);
    expect(rows[2]).toMatch(/,現金,未来を掴め,電子,1,1000,1000,$/);
    expect(rows[3]).toMatch(/,その他,More 分散型SNS,電子,1,500,500,取り消し$/);
  });

  it("知らないイベント名なら先頭のイベントにする", async () => {
    const res = await app.request("/admin/report?event=nope", { method: "GET" }, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("テストイベント");
  });
});
