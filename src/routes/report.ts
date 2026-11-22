/** 集計 /admin/report と CSV。sales-aggregator への転記用(自動連携はしない) */
import { Hono } from "hono";
import { html, raw } from "hono/html";
import type { AppEnv } from "../env";
import { dateTimeJa, layout, yen } from "../views/layout";

const app = new Hono<AppEnv>();

/** 集計ページの見た目。PC では 2 つの表を横に並べる */
const REPORT_CSS = `
.rep.wrap{max-width:1040px;padding-bottom:40px}
@media (min-width:900px){.rep.wrap{grid-template-columns:1fr 1.3fr;align-items:start;padding:24px 32px 48px}.rep>p,.rep>h1,.rep>nav{grid-column:1/-1}}
.rep h1{font-size:24px}
.evs{display:flex;flex-wrap:wrap;gap:8px}
.big{font-size:30px;font-weight:800;font-variant-numeric:tabular-nums}
.scroll{overflow-x:auto}
.table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.table th,.table td{padding:8px 6px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
.table th{white-space:nowrap;font-size:12px;color:var(--muted)}
.table tbody tr:hover{background:var(--soft)}
.table .num{text-align:right;white-space:nowrap}
`;

const PAY_LABEL: Record<string, string> = { cash: "現金", paypay: "PayPay", tbf_postpay: "技術書典後払い", other: "その他" };
const KIND_LABEL: Record<string, string> = { paper: "紙", ebook: "電子", set: "紙+電子" };

type EventRow = { id: string; name: string; starts_on: string | null; ends_on: string | null };
type PayRow = { payment_method: string; purchases: number; amount: number };
type ItemRow = { book_id: string; title: string; kind: string; quantity: number; amount: number };
type CsvRow = {
  purchase_id: string; created_at: number; voided_at: number | null; event_name: string; payment_method: string;
  title: string; kind: string; quantity: number; unit_price_jpy: number;
};

async function pickEvent(db: D1Database, wanted: string | undefined): Promise<{ events: EventRow[]; event: EventRow | null }> {
  const { results: events } = await db.prepare("SELECT id, name, starts_on, ends_on FROM events ORDER BY starts_on DESC, id").all<EventRow>();
  const event = events.find((e) => e.id === wanted) ?? events[0] ?? null;
  return { events, event };
}

app.get("/report", async (c) => {
  const db = c.env.DB;
  const { events, event } = await pickEvent(db, c.req.query("event"));
  if (!event) return c.html(layout({ title: "集計 | 428lab books", body: html`<div class="wrap"><p>イベントがありません。</p></div>` }));

  const [byPay, byItem, voided, tickets] = await Promise.all([
    db.prepare(
      `SELECT payment_method, COUNT(*) AS purchases, SUM(total_jpy) AS amount
         FROM purchases WHERE event_id = ?1 AND voided_at IS NULL GROUP BY payment_method`,
    ).bind(event.id).all<PayRow>(),
    db.prepare(
      `SELECT b.id AS book_id, b.title, v.kind, SUM(pi.quantity) AS quantity, SUM(pi.quantity * pi.unit_price_jpy) AS amount
         FROM purchase_items pi
         JOIN purchases p ON p.id = pi.purchase_id
         JOIN variants v ON v.id = pi.variant_id
         JOIN books b ON b.id = v.book_id
        WHERE p.event_id = ?1 AND p.voided_at IS NULL
        GROUP BY b.id, v.kind ORDER BY b.sort DESC, b.id, CASE v.kind WHEN 'paper' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END`,
    ).bind(event.id).all<ItemRow>(),
    db.prepare("SELECT COUNT(*) AS n FROM purchases WHERE event_id = ?1 AND voided_at IS NOT NULL").bind(event.id).first<{ n: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS issued, (SELECT COUNT(*) FROM downloads d JOIN tokens t2 ON t2.id = d.token_id JOIN purchases p2 ON p2.id = t2.purchase_id WHERE p2.event_id = ?1) AS downloads
         FROM tokens t JOIN purchases p ON p.id = t.purchase_id WHERE p.event_id = ?1`,
    ).bind(event.id).first<{ issued: number; downloads: number }>(),
  ]);
  const totalPurchases = byPay.results.reduce((a, r) => a + r.purchases, 0);
  const totalAmount = byPay.results.reduce((a, r) => a + (r.amount ?? 0), 0);

  const body = html`
<div class="wrap rep stack">
  <p class="small"><a href="/admin">← POS に戻る</a></p>
  <h1>集計</h1>
  <nav class="evs" aria-label="イベント">
    ${events.map((e) => html`<a class="btn ${e.id === event.id ? "btn-primary" : ""}" href="/admin/report?event=${e.id}" ${e.id === event.id ? html`aria-current="page"` : ""}>${e.name}</a>`)}
  </nav>
  <section class="card stack">
    <h2>${event.name}</h2>
    <p class="big">${yen(totalAmount)} <span class="muted small" style="font-weight:400">/ ${totalPurchases} 件</span></p>
    <table class="table">
      <thead><tr><th>決済手段</th><th class="num">件数</th><th class="num">金額</th></tr></thead>
      <tbody>
        ${byPay.results.map((r) => html`<tr><td>${PAY_LABEL[r.payment_method] ?? r.payment_method}</td><td class="num">${r.purchases}</td><td class="num">${yen(r.amount ?? 0)}</td></tr>`)}
      </tbody>
    </table>
    <p class="muted small">取り消し ${voided?.n ?? 0} 件(集計から除外)。券の発行 ${tickets?.issued ?? 0} 枚、ダウンロード ${tickets?.downloads ?? 0} 回。</p>
  </section>
  <section class="card stack">
    <h2>商品別</h2>
    <div class="scroll">
    <table class="table">
      <thead><tr><th>本</th><th>種類</th><th class="num">数量</th><th class="num">金額</th></tr></thead>
      <tbody>
        ${byItem.results.length === 0 ? html`<tr><td colspan="4" class="muted">まだ売上がありません</td></tr>` : ""}
        ${byItem.results.map((r) => html`<tr><td>${r.title}</td><td>${KIND_LABEL[r.kind] ?? r.kind}</td><td class="num">${r.quantity}</td><td class="num">${yen(r.amount ?? 0)}</td></tr>`)}
      </tbody>
    </table>
    </div>
  </section>
  <p><a class="btn" href="/admin/report.csv?event=${event.id}">CSV をダウンロード(1 行 = 購入 1 品目)</a></p>
</div>`;
  return c.html(
    layout({
      title: `集計 ${event.name} | 428lab books`,
      body,
      head: html`<style>${raw(REPORT_CSS)}</style>`,
    }),
  );
});

function csvCell(v: string | number | null): string {
  const s = v === null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

app.get("/report.csv", async (c) => {
  const db = c.env.DB;
  const { event } = await pickEvent(db, c.req.query("event"));
  if (!event) return c.text("イベントがありません", 404);
  const { results } = await db.prepare(
    `SELECT p.id AS purchase_id, p.created_at, p.voided_at, e.name AS event_name, p.payment_method,
            b.title, v.kind, pi.quantity, pi.unit_price_jpy
       FROM purchase_items pi
       JOIN purchases p ON p.id = pi.purchase_id
       JOIN events e ON e.id = p.event_id
       JOIN variants v ON v.id = pi.variant_id
       JOIN books b ON b.id = v.book_id
      WHERE p.event_id = ?1
      ORDER BY p.created_at, p.rowid, b.sort DESC, CASE v.kind WHEN 'paper' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END`,
  ).bind(event.id).all<CsvRow>();
  const header = ["購入ID", "日時", "イベント", "決済手段", "本", "種類", "数量", "単価", "金額", "取り消し"];
  const lines = [header.join(",")];
  for (const r of results) {
    lines.push(
      [
        r.purchase_id, dateTimeJa(r.created_at), r.event_name, PAY_LABEL[r.payment_method] ?? r.payment_method, r.title,
        KIND_LABEL[r.kind] ?? r.kind, r.quantity, r.unit_price_jpy, r.quantity * r.unit_price_jpy, r.voided_at ? "取り消し" : "",
      ].map(csvCell).join(","),
    );
  }
  // Excel で開けるよう BOM 付き UTF-8 と CRLF
  const csv = `﻿${lines.join("\r\n")}\r\n`;
  return c.body(csv, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="sales-${event.id}.csv"`,
    "Cache-Control": "private, no-store",
  });
});

export default app;
