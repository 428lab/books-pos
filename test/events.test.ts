import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { endOfDayJst, existedAt, ticketExpiry } from "../src/lib/events";
import { seedCatalog } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

async function api(method: string, path: string, body?: unknown) {
  return app.request(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
}
async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

type Ev = {
  id: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  ticket_until: string | null;
  ticket_expired: boolean;
  overrides: number;
  purchases: number;
  has_purchases: boolean;
  is_current: boolean;
};
type Cell = { kind: string; variant_id: string | null; default_price_jpy: number | null; price_jpy: number | null; effective_price_jpy: number | null };
type Table = { event: Ev; books: { id: string; cells: Cell[] }[]; other_events: { id: string; name: string }[] };

function cell(t: Table, book: string, kind: string): Cell {
  return t.books.find((b) => b.id === book)!.cells.find((c) => c.kind === kind)!;
}

async function purchase(eventId: string, items: { variant_id: string; quantity: number }[]) {
  return api("POST", "/admin/api/purchases", { event_id: eventId, payment_method: "cash", items });
}

describe("イベントの管理 /admin/api/events", () => {
  it("一覧には seed のイベントが上書き 0 件・購入 0 件で載る", async () => {
    const res = await api("GET", "/admin/api/events");
    expect(res.status).toBe(200);
    const data = await json<{ events: Ev[]; today: string }>(res);
    expect(data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(data.events).toHaveLength(1);
    expect(data.events[0]).toMatchObject({ id: "ev1", name: "テストイベント", overrides: 0, purchases: 0, has_purchases: false, ticket_until: null, ticket_expired: false });
  });

  it("追加できる。ID を省略すると ev- で始まる ID が付く。券の期限も入れられる", async () => {
    const a = await api("POST", "/admin/api/events", { id: "tbf22", name: " 技術書典22 ", starts_on: "2027-05-30", ends_on: "2027-05-30", ticket_until: "2099-12-31" });
    expect(a.status).toBe(201);
    expect((await json<{ event: Ev }>(a)).event).toMatchObject({
      id: "tbf22",
      name: "技術書典22",
      starts_on: "2027-05-30",
      ends_on: "2027-05-30",
      ticket_until: "2099-12-31",
      ticket_expired: false,
      is_current: false,
    });

    const b = await api("POST", "/admin/api/events", { name: "委託販売" });
    expect(b.status).toBe(201);
    const ev = (await json<{ event: Ev }>(b)).event;
    expect(ev.id).toMatch(/^ev-[a-z2-9]{6}$/);
    expect(ev.starts_on).toBeNull();
    expect(ev.ticket_until).toBeNull();

    // 一覧は開催日の新しい順、日付の無いものは後ろ
    const list = (await json<{ events: Ev[] }>(await api("GET", "/admin/api/events"))).events.map((e) => e.id);
    expect(list).toEqual(["tbf22", "ev1", ev.id]);
  });

  it("不正な入力は 400、重複した ID は 409", async () => {
    expect((await api("POST", "/admin/api/events", { name: "" })).status).toBe(400);
    expect((await api("POST", "/admin/api/events", { id: "Bad ID", name: "x" })).status).toBe(400);
    expect((await api("POST", "/admin/api/events", { name: "x", starts_on: "2027/01/01" })).status).toBe(400);
    expect((await api("POST", "/admin/api/events", { name: "x", starts_on: "2027-02-01", ends_on: "2027-01-01" })).status).toBe(400);
    expect((await api("POST", "/admin/api/events", { name: "x", ticket_until: "2027/12/31" })).status).toBe(400);
    // 券の期限は開催日(終了日、無ければ開始日)より前にできない
    const early = await api("POST", "/admin/api/events", { name: "x", starts_on: "2027-05-29", ends_on: "2027-05-30", ticket_until: "2027-05-29" });
    expect(early.status).toBe(400);
    expect((await json<{ error: string }>(early)).error).toContain("券の期限");
    expect((await api("POST", "/admin/api/events", { name: "x", starts_on: "2027-05-30", ticket_until: "2027-05-29" })).status).toBe(400);
    expect((await api("POST", "/admin/api/events", { name: "x", copy_from: "nope" })).status).toBe(404);
    const dup = await api("POST", "/admin/api/events", { id: "ev1", name: "x" });
    expect(dup.status).toBe(409);
    expect((await json<{ error: string }>(dup)).error).toContain("既に");
  });

  it("名前と日付を直せる", async () => {
    const res = await api("PATCH", "/admin/api/events/ev1", { name: "直した名前", ends_on: "2026-11-24" });
    expect(res.status).toBe(200);
    expect((await json<{ event: Ev }>(res)).event).toMatchObject({ name: "直した名前", starts_on: "2026-11-23", ends_on: "2026-11-24" });
    expect((await api("PATCH", "/admin/api/events/nope", { name: "x" })).status).toBe(404);
  });

  it("券の期限を入れたり消したりできる。過ぎた日付は ticket_expired になり、画面にも赤く出る", async () => {
    // 終了日(2026-11-23)以降で、もう過ぎている日付
    const set = await api("PATCH", "/admin/api/events/ev1", { ticket_until: "2026-11-25" });
    expect(set.status).toBe(200);
    expect((await json<{ event: Ev }>(set)).event).toMatchObject({ ticket_until: "2026-11-25", ticket_expired: true });
    const page = await (await app.request("/admin/events/ev1", { method: "GET" }, env)).text();
    expect(page).toContain("券の期限 2026/11/25(水) を過ぎています");
    expect(page).toMatch(/id="ed-until"[^>]*value="2026-11-25"/);
    const list = await (await app.request("/admin/events", { method: "GET" }, env)).text();
    expect(list).toContain("券の期限切れ");

    // 開催日より前には直せない。名前だけの変更では期限は保たれる
    expect((await api("PATCH", "/admin/api/events/ev1", { ticket_until: "2026-11-22" })).status).toBe(400);
    expect((await json<{ event: Ev }>(await api("PATCH", "/admin/api/events/ev1", { name: "名前だけ" }))).event.ticket_until).toBe("2026-11-25");

    // 先の日付にすると期限切れでなくなる。null で消すと通常(購入から N 日)に戻る
    const future = await json<{ event: Ev }>(await api("PATCH", "/admin/api/events/ev1", { ticket_until: "2099-12-31" }));
    expect(future.event).toMatchObject({ ticket_until: "2099-12-31", ticket_expired: false });
    expect(await (await app.request("/admin/events/ev1", { method: "GET" }, env)).text()).toContain("券は 2099/12/31(木) まで");
    const cleared = await json<{ event: Ev }>(await api("PATCH", "/admin/api/events/ev1", { ticket_until: null }));
    expect(cleared.event).toMatchObject({ ticket_until: null, ticket_expired: false });
    expect(await (await app.request("/admin/events/ev1", { method: "GET" }, env)).text()).toContain("券は購入から 365 日");

    // POS の商品一覧にも載る(POS が「券は○日まで」を出す)
    await api("PATCH", "/admin/api/events/ev1", { ticket_until: "2099-12-31" });
    const cat = await json<{ events: { id: string; ticket_until: string | null }[] }>(await api("GET", "/admin/api/catalog"));
    expect(cat.events.find((e) => e.id === "ev1")!.ticket_until).toBe("2099-12-31");
  });

  it("券の期限の計算は日本時間のその日の終わり", () => {
    // 2026-11-28 23:59:59 JST = 2026-11-28 14:59:59 UTC
    expect(endOfDayJst("2026-11-28")).toBe(Date.UTC(2026, 10, 28, 14, 59, 59) / 1000);
    const now = 1_700_000_000;
    expect(ticketExpiry({ ticket_until: null }, now, 365 * 86400)).toBe(now + 365 * 86400);
    expect(ticketExpiry({ ticket_until: "2026-11-28" }, now, 365 * 86400)).toBe(endOfDayJst("2026-11-28"));
  });

  it("購入の記録があるイベントは消せない。無ければ価格ごと消える", async () => {
    await api("POST", "/admin/api/events", { id: "tmp", name: "一時", copy_from: "ev1" });
    await api("PUT", "/admin/api/events/tmp/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }] });
    expect((await api("DELETE", "/admin/api/events/tmp")).status).toBe(200);
    expect((await api("GET", "/admin/api/events/tmp/prices")).status).toBe(404);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM event_prices").first<{ n: number }>();
    expect(n!.n).toBe(0);

    const made = await purchase("ev1", [{ variant_id: "tbf21-set", quantity: 1 }]);
    expect(made.status).toBe(201);
    const res = await api("DELETE", "/admin/api/events/ev1");
    expect(res.status).toBe(409);
    expect((await api("GET", "/admin/api/events/ev1/prices")).status).toBe(200);

    // 取り消しても記録は残るので、購入 0 件・has_purchases true になり、やはり消せない(画面はこれでボタンを無効にする)
    const { purchase_id } = await json<{ purchase_id: string }>(made);
    expect((await api("POST", `/admin/api/purchases/${purchase_id}/void`, { reason: "test" })).status).toBe(200);
    const ev = (await json<{ events: Ev[] }>(await api("GET", "/admin/api/events"))).events.find((x) => x.id === "ev1")!;
    expect(ev).toMatchObject({ purchases: 0, has_purchases: true });
    expect((await api("DELETE", "/admin/api/events/ev1")).status).toBe(409);
    const page = await (await app.request("/admin/events/ev1", { method: "GET" }, env)).text();
    expect(page).toMatch(/id="del-run"[^>]*disabled/);
  });
});

describe("イベントごとの価格 /admin/api/events/:id/prices", () => {
  it("価格表は本 × 2 種類(紙+電子 → 電子)。品目が無い種類は variant_id が null。無効な紙のみは出ない", async () => {
    await env.DB.prepare("DELETE FROM variants WHERE id = 'tbf20-set'").run();
    const t = (await json<{ table: Table }>(await api("GET", "/admin/api/events/ev1/prices"))).table;
    expect(t.event.id).toBe("ev1");
    expect(t.books.map((b) => b.id)).toEqual(["tbf21", "tbf20"]);
    expect(t.books[0]!.cells.map((c) => c.kind)).toEqual(["set", "ebook"]);
    expect(cell(t, "tbf21", "set")).toEqual({ kind: "set", variant_id: "tbf21-set", default_price_jpy: 1500, price_jpy: null, effective_price_jpy: 1500 });
    expect(cell(t, "tbf21", "ebook")).toMatchObject({ variant_id: "tbf21-ebook", default_price_jpy: 1000, effective_price_jpy: 1000 });
    expect(cell(t, "tbf20", "set")).toMatchObject({ variant_id: null, default_price_jpy: null, effective_price_jpy: null });
    expect(t.other_events).toEqual([]);
  });

  it("上書きを入れると POS の商品一覧と購入の価格がそのイベントだけ変わる", async () => {
    await env.DB.prepare("DELETE FROM variants WHERE id = 'tbf20-set'").run(); // 品目が無い組み合わせを作る
    const put = await api("PUT", "/admin/api/events/ev1/prices", {
      prices: [
        { book_id: "tbf21", kind: "set", price_jpy: 1200 }, // 通常 1500 をこのイベントだけ 1200 に
        { book_id: "tbf20", kind: "set", price_jpy: "1,300" }, // 品目が無いので作られる。文字列の桁区切りも受ける
        { book_id: "tbf21", kind: "ebook", price_jpy: null }, // 上書き無し = 通常のまま
      ],
    });
    expect(put.status).toBe(200);
    const t = (await json<{ table: Table }>(put)).table;
    expect(t.event.overrides).toBe(2);
    expect(cell(t, "tbf21", "set")).toMatchObject({ price_jpy: 1200, effective_price_jpy: 1200, default_price_jpy: 1500 });
    expect(cell(t, "tbf20", "set")).toMatchObject({ variant_id: "tbf20-set", price_jpy: 1300, default_price_jpy: null });
    expect(cell(t, "tbf21", "ebook")).toMatchObject({ price_jpy: null, effective_price_jpy: 1000 });

    // 通常価格(variants)は変わっていない
    const v = await env.DB.prepare("SELECT price_jpy FROM variants WHERE id = 'tbf21-set'").first<{ price_jpy: number }>();
    expect(v!.price_jpy).toBe(1500);

    // POS の商品一覧には通常価格と {イベント: 価格} の両方が載る
    const cat = await json<{ books: { id: string; variants: { id: string; price_jpy: number | null; event_prices: Record<string, number> }[] }[] }>(
      await api("GET", "/admin/api/catalog"),
    );
    const tbf21 = cat.books.find((b) => b.id === "tbf21")!;
    expect(tbf21.variants.find((x) => x.id === "tbf21-set")).toMatchObject({ price_jpy: 1500, event_prices: { ev1: 1200 } });
    expect(tbf21.variants.find((x) => x.id === "tbf21-ebook")).toMatchObject({ price_jpy: 1000, event_prices: {} });
    expect(cat.books.find((b) => b.id === "tbf20")!.variants.map((x) => x.id)).toContain("tbf20-set");

    // ev1 での購入はイベントの価格、別のイベントでは通常価格
    const a = await purchase("ev1", [
      { variant_id: "tbf21-set", quantity: 2 },
      { variant_id: "tbf20-set", quantity: 1 },
    ]);
    expect(a.status).toBe(201);
    expect((await json<{ total_jpy: number }>(a)).total_jpy).toBe(1200 * 2 + 1300);
    const rows = await env.DB.prepare("SELECT variant_id, unit_price_jpy FROM purchase_items ORDER BY variant_id").all<{ variant_id: string; unit_price_jpy: number }>();
    expect(rows.results).toEqual([
      { variant_id: "tbf20-set", unit_price_jpy: 1300 },
      { variant_id: "tbf21-set", unit_price_jpy: 1200 },
    ]);

    await api("POST", "/admin/api/events", { id: "ev2", name: "別のイベント" });
    const b = await purchase("ev2", [{ variant_id: "tbf21-set", quantity: 1 }]);
    expect((await json<{ total_jpy: number }>(b)).total_jpy).toBe(1500);
    const c = await purchase("ev2", [{ variant_id: "tbf20-set", quantity: 1 }]);
    expect(c.status).toBe(400);
    expect((await json<{ error: string }>(c)).error).toContain("価格が未定");
  });

  it("null を入れると上書きが消えて通常価格に戻る", async () => {
    await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }] });
    const t = (await json<{ table: Table }>(await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: "" }] }))).table;
    expect(t.event.overrides).toBe(0);
    expect(cell(t, "tbf21", "set")).toMatchObject({ price_jpy: null, effective_price_jpy: 1500 });
  });

  it("不正な価格・知らない本・売らない種類(紙のみ)・重複は弾き、何も書かない", async () => {
    for (const prices of [
      [{ book_id: "tbf21", kind: "set", price_jpy: -1 }],
      [{ book_id: "tbf21", kind: "set", price_jpy: 12.5 }],
      [{ book_id: "tbf21", kind: "set", price_jpy: "abc" }],
      [{ book_id: "tbf21", kind: "poster", price_jpy: 100 }],
      [{ book_id: "tbf21", kind: "paper", price_jpy: 100 }], // 紙のみは売らない
      [{ book_id: "tbf21", kind: "set", price_jpy: 100 }, { book_id: "tbf21", kind: "set", price_jpy: 200 }],
    ]) {
      expect((await api("PUT", "/admin/api/events/ev1/prices", { prices })).status).toBe(400);
    }
    expect((await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "nope", kind: "set", price_jpy: 100 }] })).status).toBe(404);
    expect((await api("PUT", "/admin/api/events/ev1/prices", { prices: "x" })).status).toBe(400);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM event_prices").first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it("別のイベントから価格をコピーできる(作るときも、あとからも)", async () => {
    await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }, { book_id: "tbf21", kind: "ebook", price_jpy: 900 }] });
    const made = await api("POST", "/admin/api/events", { id: "ev2", name: "コピーして作る", copy_from: "ev1" });
    expect(made.status).toBe(201);
    expect((await json<{ event: Ev }>(made)).event.overrides).toBe(2);
    let t = (await json<{ table: Table }>(await api("GET", "/admin/api/events/ev2/prices"))).table;
    expect(cell(t, "tbf21", "set").price_jpy).toBe(1200);
    expect(t.other_events.map((e) => e.id)).toEqual(["ev1"]);

    // ev2 を別の値にしてから ev1 を写し直すと、ev1 と同じになる(ev2 だけにあった上書きは消える)
    await api("PUT", "/admin/api/events/ev2/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 999 }, { book_id: "tbf20", kind: "ebook", price_jpy: 400 }] });
    const copied = await api("POST", "/admin/api/events/ev2/prices/copy", { from: "ev1" });
    expect(copied.status).toBe(200);
    t = (await json<{ table: Table }>(copied)).table;
    expect(t.event.overrides).toBe(2);
    expect(cell(t, "tbf21", "set").price_jpy).toBe(1200);
    expect(cell(t, "tbf20", "ebook").price_jpy).toBeNull();

    expect((await api("POST", "/admin/api/events/ev2/prices/copy", { from: "ev2" })).status).toBe(400);
    expect((await api("POST", "/admin/api/events/ev2/prices/copy", { from: "nope" })).status).toBe(404);
  });
});

describe("画面 /admin/events", () => {
  it("一覧と価格表が開き、無いイベントは 404", async () => {
    const list = await app.request("/admin/events", { method: "GET" }, env);
    expect(list.status).toBe(200);
    expect(await list.text()).toContain("テストイベント");
    const page = await app.request("/admin/events/ev1", { method: "GET" }, env);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("テストイベント");
    expect(html).toContain("未来を掴め");
    expect((await app.request("/admin/events/nope", { method: "GET" }, env)).status).toBe(404);
    expect((await app.request("/admin/events.js", { method: "GET" }, env)).headers.get("content-type")).toContain("javascript");
  });

  it("一覧には新刊のそのイベントでの価格が載り、価格表からの POS リンクは同じイベントを選ぶ", async () => {
    await api("PUT", "/admin/api/events/ev1/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }] });
    const list = await (await app.request("/admin/events", { method: "GET" }, env)).text();
    expect(list).toContain("紙+電子 ¥1,200 · 電子 ¥1,000");
    expect(list).toContain("通常と違う価格 <b>1</b> 件");
    const page = await (await app.request("/admin/events/ev1", { method: "GET" }, env)).text();
    expect(page).toContain('href="/admin?event=ev1"');
    expect(page).toContain("このイベントだけ");
    expect(page).not.toContain("既定");
  });

  it("管理画面はどのページも一番上に同じタブ(レジ / 集計 / 売上入力 / イベントと価格)が出る", async () => {
    const pos = await (await app.request("/admin", { method: "GET" }, env)).text();
    expect(pos).toContain('id="pn-link"'); // 商品の上の「価格を直す」
    for (const path of ["/admin", "/admin/report", "/admin/sales", "/admin/events", "/admin/events/ev1"]) {
      const html = await (await app.request(path, { method: "GET" }, env)).text();
      expect(html).toContain('class="adm-tabs"');
      expect(html).toContain('href="/admin/events"');
      expect(html).toContain('href="/admin/report"');
      expect(html).toContain('href="/admin/sales"');
      expect(html).toMatch(/<a href="\/admin(\?event=ev1)?"[^>]*>レジ<\/a>/);
    }
    expect(pos).toMatch(/<a href="\/admin" aria-current="page">レジ<\/a>/);
  });
});

describe("過去のイベントには、その時点で出ていた本だけを並べる", () => {
  // ev1 は 2026-11-23。その前の回(2026-04-12)のイベントを足し、本に発行日を入れる
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("UPDATE books SET published_on = '2026-11-23' WHERE id = 'tbf21'"),
      env.DB.prepare("UPDATE books SET published_on = '2026-04-11' WHERE id = 'tbf20'"),
      env.DB.prepare("INSERT INTO events (id, name, starts_on, ends_on) VALUES ('past', '前の回', '2026-04-12', '2026-04-12')"),
      env.DB.prepare("INSERT INTO events (id, name) VALUES ('nodate', '日付なし')"),
    ]);
  });
  const bookIds = async (id: string) => (await json<{ table: { books: { id: string }[] } }>(await api("GET", `/admin/api/events/${id}/prices`))).table.books.map((b) => b.id);

  it("判定は「発行日がイベントの最終日(無ければ開始日)以前」。発行日かイベントの日付が無ければ扱う", () => {
    expect(existedAt("2026-04-11", { starts_on: "2026-04-12", ends_on: "2026-04-12" })).toBe(true);
    expect(existedAt("2026-04-12", { starts_on: "2026-04-12", ends_on: "2026-04-12" })).toBe(true);
    expect(existedAt("2026-11-23", { starts_on: "2026-04-12", ends_on: "2026-04-12" })).toBe(false);
    // 会期が複数日なら最終日まで
    expect(existedAt("2026-04-20", { starts_on: "2026-04-11", ends_on: "2026-04-26" })).toBe(true);
    expect(existedAt("2026-04-20", { starts_on: "2026-04-11", ends_on: null })).toBe(false);
    expect(existedAt(null, { starts_on: "2026-04-12", ends_on: "2026-04-12" })).toBe(true);
    expect(existedAt("2026-11-23", { starts_on: null, ends_on: null })).toBe(true);
  });

  it("価格表は、後の回の本を出さない。日付の無いイベントと後の回のイベントには全部出る", async () => {
    expect(await bookIds("past")).toEqual(["tbf20"]);
    expect(await bookIds("ev1")).toEqual(["tbf21", "tbf20"]);
    expect(await bookIds("nodate")).toEqual(["tbf21", "tbf20"]);
    const page = await (await app.request("/admin/events/past", { method: "GET" }, env)).text();
    expect(page).toContain("More 分散型SNS");
    expect(page).not.toContain("未来を掴め");
    expect(page).toContain("最終日より後に出た本は並びません");
  });

  it("まだ出ていない本にはイベントの価格を入れられない(上書きを消すのは通す)", async () => {
    const res = await api("PUT", "/admin/api/events/past/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: 1200 }] });
    expect(res.status).toBe(400);
    expect((await json<{ error: string }>(res)).error).toContain("まだ出ていません");
    expect((await api("PUT", "/admin/api/events/past/prices", { prices: [{ book_id: "tbf21", kind: "set", price_jpy: null }] })).status).toBe(200);
    expect((await api("PUT", "/admin/api/events/past/prices", { prices: [{ book_id: "tbf20", kind: "ebook", price_jpy: 400 }] })).status).toBe(200);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM event_prices").first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it("売上入力にも後の回の本は出ず、数量も入れられない", async () => {
    const g = await json<{ grid: { books: { id: string }[] } }>(await api("GET", "/admin/api/sales?event=past&month=2026-04"));
    expect(g.grid.books.map((b) => b.id)).toEqual(["tbf20"]);
    const bad = await api("PUT", "/admin/api/sales", { event_id: "past", month: "2026-04", entries: [{ book_id: "tbf21", kind: "set", quantity: 3 }] });
    expect(bad.status).toBe(400);
    expect((await api("PUT", "/admin/api/sales", { event_id: "past", month: "2026-04", entries: [{ book_id: "tbf20", kind: "ebook", quantity: 3 }] })).status).toBe(200);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sales_entries").first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it("POS の商品一覧は発行日を返し、過去のイベントでは後の回の本の購入を記録しない", async () => {
    const cat = await json<{ books: { id: string; published_on: string | null }[] }>(await api("GET", "/admin/api/catalog"));
    expect(cat.books.map((b) => [b.id, b.published_on])).toEqual([["tbf21", "2026-11-23"], ["tbf20", "2026-04-11"]]);
    const bad = await api("POST", "/admin/api/purchases", { event_id: "past", payment_method: "cash", items: [{ variant_id: "tbf21-set", quantity: 1 }] });
    expect(bad.status).toBe(400);
    expect((await json<{ error: string }>(bad)).error).toContain("まだ出ていません");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases").first<{ n: number }>())!.n).toBe(0);
    const ok = await api("POST", "/admin/api/purchases", { event_id: "past", payment_method: "cash", items: [{ variant_id: "tbf20-ebook", quantity: 1 }] });
    expect(ok.status).toBe(201);
  });

  it("一覧の見出しの価格は、そのイベントの時点でいちばん新しかった本のもの", async () => {
    const list = await (await app.request("/admin/events", { method: "GET" }, env)).text();
    const card = (id: string) => list.slice(list.indexOf(`href="/admin/events/${id}"`)).split("</li>")[0]!;
    expect(card("past")).toContain("More 分散型SNS");
    expect(card("past")).toContain("電子 ¥500");
    expect(card("past")).not.toContain("未来を掴め");
    expect(card("ev1")).toContain("未来を掴め");
    expect(card("nodate")).toContain("未来を掴め");
  });
});
