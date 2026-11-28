/** 集計 /admin/report と CSV。sales-aggregator への転記用(自動連携はしない)。画面は src/views/report.ts */
import { Hono } from "hono";
import { html } from "hono/html";
import type { AppEnv } from "../env";
import { salesCsvRows, salesSummary } from "../lib/sales";
import { adminTabs, dateTimeJa, layout } from "../views/layout";
import { type EventRow, type ItemRow, KIND_LABEL, PAY_LABEL, type PayRow, reportPage } from "../views/report";

const app = new Hono<AppEnv>();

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
  if (!event) return c.html(layout({ title: "集計 | 428lab books", body: html`${adminTabs("report")}<div class="wrap"><p>イベントがありません。</p></div>` }));

  const [byPay, byItem, voided, tickets, sales] = await Promise.all([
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
        GROUP BY b.id, v.kind ORDER BY b.sort DESC, b.id, CASE v.kind WHEN 'set' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END`,
    ).bind(event.id).all<ItemRow>(),
    db.prepare("SELECT COUNT(*) AS n FROM purchases WHERE event_id = ?1 AND voided_at IS NOT NULL").bind(event.id).first<{ n: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS issued, (SELECT COUNT(*) FROM downloads d JOIN tokens t2 ON t2.id = d.token_id JOIN purchases p2 ON p2.id = t2.purchase_id WHERE p2.event_id = ?1) AS downloads
         FROM tokens t JOIN purchases p ON p.id = t.purchase_id WHERE p.event_id = ?1`,
    ).bind(event.id).first<{ issued: number; downloads: number }>(),
    salesSummary(db, event.id),
  ]);
  return c.html(
    reportPage({
      events,
      event,
      byPay: byPay.results,
      byItem: byItem.results,
      voided: voided?.n ?? 0,
      tickets: { issued: tickets?.issued ?? 0, downloads: tickets?.downloads ?? 0 },
      sales,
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
  const [{ results }, entries] = await Promise.all([
    db.prepare(
      `SELECT p.id AS purchase_id, p.created_at, p.voided_at, e.name AS event_name, p.payment_method,
              b.title, v.kind, pi.quantity, pi.unit_price_jpy
         FROM purchase_items pi
         JOIN purchases p ON p.id = pi.purchase_id
         JOIN events e ON e.id = p.event_id
         JOIN variants v ON v.id = pi.variant_id
         JOIN books b ON b.id = v.book_id
        WHERE p.event_id = ?1
        ORDER BY p.created_at, p.rowid, b.sort DESC, CASE v.kind WHEN 'set' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END`,
    ).bind(event.id).all<CsvRow>(),
    salesCsvRows(db, event.id),
  ]);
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
  // 後から入れた売上は「購入 ID = 後入力-<行番号>、日時 = 月」で続ける
  for (const s of entries) {
    lines.push(
      [`後入力-${s.id}`, s.month, event.name, "後入力", s.title, KIND_LABEL[s.kind] ?? s.kind, s.quantity, s.unit_price_jpy, s.quantity * s.unit_price_jpy, ""].map(csvCell).join(","),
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
