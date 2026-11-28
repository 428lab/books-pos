import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { seedCatalog } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

async function api(method: string, path: string, body?: unknown) {
  return app.request(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
}
type Cell = { kind: string; variant_id: string | null; quantity: number; unit_price_jpy: number | null; price_jpy: number | null };
type Grid = { event: { id: string }; month: string; months: { month: string; quantity: number; amount: number }[]; books: { id: string; cells: Cell[] }[]; updated_at: number | null };
async function grid(res: Response): Promise<Grid> {
  return ((await res.json()) as { grid: Grid }).grid;
}
function cell(g: Grid, book: string, kind: string): Cell {
  return g.books.find((b) => b.id === book)!.cells.find((c) => c.kind === kind)!;
}
const put = (entries: unknown, month = "2026-12", event_id = "ev1") => api("PUT", "/admin/api/sales", { event_id, month, entries });

describe("後から入れる売上 /admin/api/sales", () => {
  it("空の月は数量 0、価格はそのイベントの価格(未定の品目は null)。種類は 紙+電子 → 電子", async () => {
    await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }] });
    const res = await api("GET", "/admin/api/sales?event=ev1&month=2026-12");
    expect(res.status).toBe(200);
    const g = await grid(res);
    expect(g.month).toBe("2026-12");
    expect(g.months).toEqual([]);
    expect(g.books[0]!.cells.map((c) => c.kind)).toEqual(["set", "ebook"]);
    expect(cell(g, "tbf21", "set")).toMatchObject({ quantity: 0, unit_price_jpy: null, price_jpy: 1200 });
    expect(cell(g, "tbf21", "ebook")).toMatchObject({ quantity: 0, price_jpy: 1000 });
    expect(cell(g, "tbf20", "set")).toMatchObject({ variant_id: "tbf20-set", price_jpy: null });
  });

  it("数量を入れると保存時点の価格を写し、月ごとにまとまる。0 で消える", async () => {
    await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }] });
    const res = await put([
      { book_id: "tbf21", kind: "set", quantity: 3 },
      { book_id: "tbf21", kind: "ebook", quantity: "2" },
      { book_id: "tbf20", kind: "ebook", quantity: 0 }, // 0 は何もしない
    ]);
    expect(res.status).toBe(200);
    let g = await grid(res);
    expect(cell(g, "tbf21", "set")).toMatchObject({ quantity: 3, unit_price_jpy: 1200 });
    expect(cell(g, "tbf21", "ebook")).toMatchObject({ quantity: 2, unit_price_jpy: 1000 });
    expect(g.months).toEqual([{ month: "2026-12", quantity: 5, amount: 3 * 1200 + 2 * 1000 }]);
    expect(g.updated_at).toBeGreaterThan(0);

    // あとで価格を変えても、入れてある行の単価は変わらない。数量を直すと新しい価格になる
    await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1300 }] });
    g = await grid(await api("GET", "/admin/api/sales?event=ev1&month=2026-12"));
    expect(cell(g, "tbf21", "set")).toMatchObject({ quantity: 3, unit_price_jpy: 1200, price_jpy: 1300 });
    g = await grid(await put([{ book_id: "tbf21", kind: "set", quantity: 4 }]));
    expect(cell(g, "tbf21", "set")).toMatchObject({ quantity: 4, unit_price_jpy: 1300 });

    // 別の月は別に数える。0 にすると行が消える
    g = await grid(await put([{ book_id: "tbf21", kind: "set", quantity: 1 }], "2027-01"));
    expect(g.months.map((m) => m.month)).toEqual(["2027-01", "2026-12"]);
    g = await grid(await put([{ book_id: "tbf21", kind: "set", quantity: 0 }, { book_id: "tbf21", kind: "ebook", quantity: "" }]));
    expect(g.months).toEqual([{ month: "2027-01", quantity: 1, amount: 1300 }]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sales_entries").first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it("価格が未定の品目・品目の無い組み合わせ・不正な値は弾き、何も書かない", async () => {
    expect((await put([{ book_id: "tbf20", kind: "set", quantity: 1 }])).status).toBe(400); // 価格未定
    expect((await put([{ book_id: "tbf20", kind: "paper", quantity: 1 }])).status).toBe(404); // 品目なし(紙のみは売らない)
    expect((await put([{ book_id: "tbf21", kind: "set", quantity: -1 }])).status).toBe(400);
    expect((await put([{ book_id: "tbf21", kind: "set", quantity: 1.5 }])).status).toBe(400);
    expect((await put([{ book_id: "tbf21", kind: "set", quantity: 1 }, { book_id: "tbf21", kind: "set", quantity: 2 }])).status).toBe(400);
    expect((await put([{ book_id: "tbf21", kind: "set", quantity: 1 }], "2026-13")).status).toBe(400);
    expect((await put([{ book_id: "tbf21", kind: "set", quantity: 1 }], "2026-12", "nope")).status).toBe(404);
    expect((await put("x")).status).toBe(400);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sales_entries").first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it("集計と CSV に会場の売上と並んで載り、後入力のあるイベントは消せない", async () => {
    await api("POST", "/admin/api/purchases", { event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-set", quantity: 1 }] }); // 1500
    await put([{ book_id: "tbf21", kind: "set", quantity: 3 }, { book_id: "tbf20", kind: "ebook", quantity: 2 }]); // 4500 + 1000
    await put([{ book_id: "tbf21", kind: "ebook", quantity: 1 }], "2027-01"); // 1000

    const page = await (await app.request("/admin/report?event=ev1", { method: "GET" }, env)).text();
    expect(page).toContain("後から入れた売上");
    expect(page).toMatch(/2026-12<\/a><\/td><td class="num">5<\/td><td class="num">¥5,500/);
    expect(page).toMatch(/2027-01<\/a><\/td><td class="num">1<\/td><td class="num">¥1,000/);
    expect(page).toContain("¥8,000"); // 合計 = 1500 + 6500
    expect(page).toMatch(/後から入力\(技術書典など\)<\/td><td class="num">6 冊<\/td><td class="num">¥6,500/);

    const csv = new TextDecoder().decode(new Uint8Array(await (await app.request("/admin/report.csv?event=ev1", { method: "GET" }, env)).arrayBuffer()));
    const rows = csv.split("\r\n").filter(Boolean);
    expect(rows).toHaveLength(1 + 1 + 3);
    expect(rows[2]).toMatch(/^後入力-\d+,2026-12,テストイベント,後入力,未来を掴め,紙\+電子,3,1500,4500,$/);
    expect(rows[4]).toMatch(/^後入力-\d+,2027-01,テストイベント,後入力,未来を掴め,電子,1,1000,1000,$/);

    await api("POST", "/admin/api/events", { id: "ev2", name: "後入力だけ" });
    await put([{ book_id: "tbf21", kind: "set", quantity: 1 }], "2026-12", "ev2");
    const del = await api("DELETE", "/admin/api/events/ev2");
    expect(del.status).toBe(409);
    expect((await del.json() as { error: string }).error).toContain("後から入れた売上");
  });
});

describe("画面 /admin/sales", () => {
  it("イベントと月を選んで開き、知らないイベントや月は既定に倒す", async () => {
    const res = await app.request("/admin/sales?event=ev1&month=2026-12", { method: "GET" }, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("売上の後入力");
    expect(html).toContain("テストイベント");
    expect(html).toContain("未来を掴め");
    expect(html).toContain('class="adm-tabs"');
    const fallback = await (await app.request("/admin/sales?event=nope&month=bad", { method: "GET" }, env)).text();
    expect(fallback).toContain("テストイベント");
    expect(fallback).toMatch(/data-month="\d{4}-\d{2}"/);
    expect((await app.request("/admin/sales.js", { method: "GET" }, env)).headers.get("content-type")).toContain("javascript");
  });
});
