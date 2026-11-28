/**
 * 後から入れる売上(技術書典のマーケット・後払いなど、POS を通らずに売れた分)。
 * 「イベント × 月 × 品目 × 数量」で持ち、集計(/admin/report)に会場の売上と並べて載せる。券は出さない。
 * 単価は保存した時点のそのイベントの価格(event_prices → variants.price_jpy)を写す。価格が未定の品目には数量を入れられない。
 */
import { EventError, type EventSummary, existedAt, getEvent, type Kind, KINDS, todayJst } from "./events";

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_QTY = 100_000;

export type SalesCell = {
  kind: Kind;
  variant_id: string | null;
  /** この月に入れてある数量(無ければ 0) */
  quantity: number;
  /** 入れたときの単価。数量が無ければ null */
  unit_price_jpy: number | null;
  /** いまのこのイベントの価格。null は未定(数量を入れられない) */
  price_jpy: number | null;
};

export type SalesBookRow = { id: string; title: string; subtitle: string | null; event_label: string | null; cover_url: string | null; cells: SalesCell[] };

export type MonthSummary = { month: string; quantity: number; amount: number };

export type SalesGrid = {
  event: EventSummary;
  month: string;
  /** このイベントで入力のある月(新しい順)と、その合計 */
  months: MonthSummary[];
  books: SalesBookRow[];
  updated_at: number | null;
};

export type SalesSummary = {
  by_month: MonthSummary[];
  by_item: { book_id: string; title: string; kind: Kind; quantity: number; amount: number }[];
  quantity: number;
  amount: number;
};

export type SalesCsvRow = { id: number; month: string; title: string; kind: Kind; quantity: number; unit_price_jpy: number };

/** 日本時間の今月(YYYY-MM) */
export function thisMonthJst(now = new Date()): string {
  return todayJst(now).slice(0, 7);
}

export function cleanMonth(v: unknown): string {
  if (typeof v !== "string" || !MONTH_RE.test(v)) throw new EventError("月は YYYY-MM で指定してください");
  return v;
}

async function requireEvent(db: D1Database, id: unknown): Promise<EventSummary> {
  if (typeof id !== "string" || !id) throw new EventError("イベントを選んでください");
  const e = await getEvent(db, id);
  if (!e) throw new EventError("イベントが見つかりません", 404);
  return e;
}

export async function listMonths(db: D1Database, eventId: string): Promise<MonthSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT month, SUM(quantity) AS quantity, SUM(quantity * unit_price_jpy) AS amount
         FROM sales_entries WHERE event_id = ?1 GROUP BY month ORDER BY month DESC`,
    )
    .bind(eventId)
    .all<MonthSummary>();
  return results;
}

type BookRow = { id: string; title: string; subtitle: string | null; event_label: string | null; cover_key: string | null; published_on: string | null };
type VariantRow = { id: string; book_id: string; kind: Kind; price_jpy: number | null; published_on?: string | null };
type EntryRow = { variant_id: string; quantity: number; unit_price_jpy: number; updated_at: number };

export async function salesGrid(db: D1Database, eventId: unknown, month: unknown): Promise<SalesGrid> {
  const event = await requireEvent(db, eventId);
  const m = cleanMonth(month);
  const [books, variants, entries, months] = await Promise.all([
    db.prepare("SELECT id, title, subtitle, event_label, cover_key, published_on FROM books WHERE is_active = 1 ORDER BY sort DESC, id").all<BookRow>(),
    db
      .prepare(
        `SELECT v.id, v.book_id, v.kind, COALESCE(ep.price_jpy, v.price_jpy) AS price_jpy
           FROM variants v LEFT JOIN event_prices ep ON ep.variant_id = v.id AND ep.event_id = ?1
          WHERE v.is_active = 1`,
      )
      .bind(event.id)
      .all<VariantRow>(),
    db.prepare("SELECT variant_id, quantity, unit_price_jpy, updated_at FROM sales_entries WHERE event_id = ?1 AND month = ?2").bind(event.id, m).all<EntryRow>(),
    listMonths(db, eventId as string),
  ]);
  const byBookKind = new Map(variants.results.map((v) => [`${v.book_id}/${v.kind}`, v]));
  const byVariant = new Map(entries.results.map((e) => [e.variant_id, e]));
  const updated = entries.results.reduce<number | null>((a, e) => (a === null || e.updated_at > a ? e.updated_at : a), null);
  return {
    event,
    month: m,
    months,
    updated_at: updated,
    // このイベントの時点でまだ出ていなかった本は並べない
    books: books.results.filter((b) => existedAt(b.published_on, event)).map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      event_label: b.event_label,
      cover_url: b.cover_key ? `/${b.cover_key.replace(/^\/+/, "")}` : null,
      cells: KINDS.map((kind) => {
        const v = byBookKind.get(`${b.id}/${kind}`) ?? null;
        const e = v ? byVariant.get(v.id) : undefined;
        return { kind, variant_id: v?.id ?? null, quantity: e?.quantity ?? 0, unit_price_jpy: e?.unit_price_jpy ?? null, price_jpy: v?.price_jpy ?? null };
      }),
    })),
  };
}

function cleanQty(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "string" ? Number(v.replace(/[,，\s]/g, "")) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX_QTY) throw new EventError("数量は 0 以上の整数で入れてください");
  return n;
}

/**
 * ある月の数量を入れ替える。数なら上書き、0 なら行を消す。
 * 単価は保存時点のそのイベントの価格。価格が未定の品目に数量を入れようとしたら弾く(先に価格を決めてもらう)。
 */
export async function setSales(db: D1Database, input: { event_id: unknown; month: unknown; entries: unknown }, operator: string | null, now: number): Promise<SalesGrid> {
  const event = await requireEvent(db, input.event_id);
  const m = cleanMonth(input.month);
  if (!Array.isArray(input.entries)) throw new EventError("entries がありません");
  if (input.entries.length > 500) throw new EventError("一度に入れられるのは 500 件までです");
  const { results: variants } = await db
    .prepare(
      `SELECT v.id, v.book_id, v.kind, COALESCE(ep.price_jpy, v.price_jpy) AS price_jpy, b.published_on
         FROM variants v JOIN books b ON b.id = v.book_id AND b.is_active = 1
         LEFT JOIN event_prices ep ON ep.variant_id = v.id AND ep.event_id = ?1
        WHERE v.is_active = 1`,
    )
    .bind(event.id)
    .all<VariantRow>();
  const byBookKind = new Map(variants.map((v) => [`${v.book_id}/${v.kind}`, v]));
  const stmts: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  for (const raw of input.entries as unknown[]) {
    const e = (raw ?? {}) as Record<string, unknown>;
    const key = `${String(e.book_id ?? "")}/${String(e.kind ?? "")}`;
    if (seen.has(key)) throw new EventError(`${key} が重複しています`);
    seen.add(key);
    const qty = cleanQty(e.quantity);
    const v = byBookKind.get(key);
    if (!v) {
      if (qty === 0) continue;
      throw new EventError(`${key} は品目がありません。先に「イベントと価格」で価格を入れてください`, 404);
    }
    if (qty === 0) {
      stmts.push(db.prepare("DELETE FROM sales_entries WHERE event_id = ?1 AND month = ?2 AND variant_id = ?3").bind(event.id, m, v.id));
      continue;
    }
    if (!existedAt(v.published_on, event)) throw new EventError(`${key} は、このイベントの時点ではまだ出ていません`);
    if (v.price_jpy === null) throw new EventError(`${key} は価格が未定です。先に「イベントと価格」で価格を入れてください`);
    stmts.push(
      db
        .prepare(
          `INSERT INTO sales_entries (event_id, month, variant_id, quantity, unit_price_jpy, updated_at, updated_by)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(event_id, month, variant_id) DO UPDATE SET quantity = excluded.quantity, unit_price_jpy = excluded.unit_price_jpy, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        )
        .bind(event.id, m, v.id, qty, v.price_jpy, now, operator),
    );
  }
  if (stmts.length) await db.batch(stmts);
  return salesGrid(db, event.id, m);
}

/** 集計ページ用。イベントの後入力を月別・商品別にまとめる */
export async function salesSummary(db: D1Database, eventId: string): Promise<SalesSummary> {
  const [byMonth, byItem] = await Promise.all([
    listMonths(db, eventId),
    db
      .prepare(
        `SELECT b.id AS book_id, b.title, v.kind, SUM(s.quantity) AS quantity, SUM(s.quantity * s.unit_price_jpy) AS amount
           FROM sales_entries s JOIN variants v ON v.id = s.variant_id JOIN books b ON b.id = v.book_id
          WHERE s.event_id = ?1
          GROUP BY b.id, v.kind ORDER BY b.sort DESC, b.id, CASE v.kind WHEN 'set' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END`,
      )
      .bind(eventId)
      .all<{ book_id: string; title: string; kind: Kind; quantity: number; amount: number }>(),
  ]);
  return {
    by_month: byMonth,
    by_item: byItem.results,
    quantity: byMonth.reduce((a, r) => a + r.quantity, 0),
    amount: byMonth.reduce((a, r) => a + r.amount, 0),
  };
}

export async function salesCsvRows(db: D1Database, eventId: string): Promise<SalesCsvRow[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.month, b.title, v.kind, s.quantity, s.unit_price_jpy
         FROM sales_entries s JOIN variants v ON v.id = s.variant_id JOIN books b ON b.id = v.book_id
        WHERE s.event_id = ?1 ORDER BY s.month, b.sort DESC, CASE v.kind WHEN 'set' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END`,
    )
    .bind(eventId)
    .all<SalesCsvRow>();
  return results;
}

/** イベントに後入力があるか(あるイベントは消せない) */
export async function hasSalesEntries(db: D1Database, eventId: string): Promise<boolean> {
  const r = await db.prepare("SELECT 1 FROM sales_entries WHERE event_id = ?1 LIMIT 1").bind(eventId).first();
  return !!r;
}
