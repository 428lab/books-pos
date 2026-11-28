/**
 * イベント(販売の場)と、イベントごとの価格。
 * 価格の既定は variants.price_jpy。event_prices に行があるイベントではそちらが勝つ(行が無ければ既定に従う)。
 * イベントの時点でまだ出ていなかった本(発行日がイベントの最終日より後)は、そのイベントでは扱わない(existedAt)。
 * 管理画面 /admin/events から足したり直したりする。seed(data/books.yaml)のイベントも同じ表に入る。
 */
import { newId } from "./id";

export type Kind = "paper" | "ebook" | "set";
/**
 * 売る種類。技術書典に合わせて「紙+電子(set)」と「電子(ebook)」の 2 つ(2026-11-28 に紙のみを廃止)。
 * paper は過去の購入記録と無効化した品目のために型と表示名にだけ残し、価格表・売上入力・POS には出さない。
 */
export const KINDS: readonly Kind[] = ["set", "ebook"];
/** イベント ID。seed と同じ規則(小文字英数とハイフン、41 文字まで) */
export const EVENT_ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PRICE = 1_000_000;

export class EventError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

export type EventSummary = {
  id: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  /** このイベントで既定と違う価格を入れた品目の数 */
  overrides: number;
  /** 取り消しを除いた購入の件数 */
  purchases: number;
  /** 取り消し済みを含めて購入の記録が 1 件でもあるか。あるイベントは消せない */
  has_purchases: boolean;
  /** 今日(日本時間)が開催期間に入っているか */
  is_current: boolean;
  /**
   * 券(ダウンロード)のリクエスト期限。'YYYY-MM-DD' なら日本時間のその日の終わりまで。
   * null なら通常(購入から TICKET_TTL_DAYS 日)。このイベントで出す券の exp に使う
   */
  ticket_until: string | null;
  /** ticket_until が今日(日本時間)より前。このままだと券を出せないので POS は電子版を含む購入を断る */
  ticket_expired: boolean;
};

export type PriceCell = {
  kind: Kind;
  /** 品目が無い(seed の prices に無かった)ときは null。価格を入れると作られる */
  variant_id: string | null;
  /** 既定の価格(variants.price_jpy)。null は未定 */
  default_price_jpy: number | null;
  /** このイベントだけの価格。null は「既定に従う」 */
  price_jpy: number | null;
  /** POS で実際に使う価格。null なら選べない */
  effective_price_jpy: number | null;
};

export type PriceBookRow = {
  id: string;
  title: string;
  subtitle: string | null;
  event_label: string | null;
  cover_url: string | null;
  cells: PriceCell[];
};

export type EventPriceTable = {
  event: EventSummary;
  books: PriceBookRow[];
  /** コピー元に選べる他のイベント */
  other_events: { id: string; name: string; overrides: number }[];
};

export type Prices = Record<Kind, number | null>;
/** イベント一覧に添える、そのイベントの時点でいちばん新しかった本と、その価格(イベントごとの実効価格) */
export type Headline = { by_event: Record<string, { book: { id: string; title: string }; prices: Prices }> };

export type EventInput = { id?: string | null; name: string; starts_on?: string | null; ends_on?: string | null; ticket_until?: string | null; copy_from?: string | null };
export type PriceEntry = { book_id: string; kind: Kind; price_jpy: number | null };

export async function headlinePrices(db: D1Database): Promise<Headline> {
  const [books, variants, events, overrides] = await Promise.all([
    db.prepare("SELECT id, title, published_on FROM books WHERE is_active = 1 ORDER BY sort DESC, id").all<{ id: string; title: string; published_on: string | null }>(),
    db.prepare("SELECT id, book_id, kind, price_jpy FROM variants WHERE is_active = 1").all<{ id: string; book_id: string; kind: Kind; price_jpy: number | null }>(),
    db.prepare("SELECT id, starts_on, ends_on FROM events").all<{ id: string; starts_on: string | null; ends_on: string | null }>(),
    db.prepare("SELECT event_id, variant_id, price_jpy FROM event_prices").all<{ event_id: string; variant_id: string; price_jpy: number }>(),
  ]);
  const over = new Map(overrides.results.map((o) => [`${o.event_id}/${o.variant_id}`, o.price_jpy]));
  const by_event: Headline["by_event"] = {};
  for (const e of events.results) {
    // そのイベントの時点で出ていた本のうち、いちばん新しいもの
    const book = books.results.find((b) => existedAt(b.published_on, e));
    if (!book) continue;
    const prices: Prices = { paper: null, ebook: null, set: null };
    for (const v of variants.results) if (v.book_id === book.id) prices[v.kind] = over.get(`${e.id}/${v.id}`) ?? v.price_jpy;
    by_event[e.id] = { book: { id: book.id, title: book.title }, prices };
  }
  return { by_event };
}

/** 日本時間の今日(YYYY-MM-DD) */
export function todayJst(now = new Date()): string {
  return now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

export function isCurrent(e: { starts_on: string | null; ends_on: string | null }, today: string): boolean {
  return !!e.starts_on && !!e.ends_on && e.starts_on <= today && today <= e.ends_on;
}

/**
 * そのイベントの時点で本が出ていたか。発行日がイベントの最終日(無ければ開始日)より後の本は、そのイベントでは扱わない
 * (過去の技術書典のイベントに、後の回の本を並べないため)。発行日かイベントの日付が無ければ、扱う。
 */
export function existedAt(publishedOn: string | null | undefined, e: { starts_on: string | null; ends_on: string | null }): boolean {
  const last = e.ends_on ?? e.starts_on;
  return !publishedOn || !last || publishedOn <= last;
}

/** 'YYYY-MM-DD' の、日本時間でのその日の終わり(23:59:59)の unix 秒 */
export function endOfDayJst(date: string): number {
  return Math.floor(Date.parse(`${date}T23:59:59+09:00`) / 1000);
}

/** このイベントで出す券の期限。券の期限(ticket_until)があればその日の終わり、無ければ購入時刻 + 通常の日数 */
export function ticketExpiry(e: { ticket_until: string | null }, now: number, ttlSeconds: number): number {
  return e.ticket_until ? endOfDayJst(e.ticket_until) : now + ttlSeconds;
}

/** POS の既定のイベント。開催中のものがあればそれ、無ければ一番新しいもの */
export function defaultEventId(events: { id: string; starts_on: string | null; ends_on: string | null }[], today: string): string | null {
  return (events.find((e) => isCurrent(e, today)) ?? events[0])?.id ?? null;
}

type EventRow = {
  id: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  ticket_until: string | null;
  overrides: number;
  purchases: number;
  all_purchases: number;
};

const EVENT_SELECT = `
  SELECT e.id, e.name, e.starts_on, e.ends_on, e.ticket_until,
         (SELECT COUNT(*) FROM event_prices ep WHERE ep.event_id = e.id) AS overrides,
         (SELECT COUNT(*) FROM purchases p WHERE p.event_id = e.id AND p.voided_at IS NULL) AS purchases,
         (SELECT COUNT(*) FROM purchases p WHERE p.event_id = e.id) AS all_purchases
    FROM events e`;

function summarize(r: EventRow, today: string): EventSummary {
  return {
    id: r.id,
    name: r.name,
    starts_on: r.starts_on,
    ends_on: r.ends_on,
    overrides: r.overrides,
    purchases: r.purchases,
    has_purchases: r.all_purchases > 0,
    is_current: isCurrent(r, today),
    ticket_until: r.ticket_until,
    ticket_expired: r.ticket_until !== null && r.ticket_until < today,
  };
}

export async function listEvents(db: D1Database, today = todayJst()): Promise<EventSummary[]> {
  // starts_on の無いイベント(「その他の販売」など)は後ろに回る(SQLite は NULL を最小として並べる)
  const { results } = await db.prepare(`${EVENT_SELECT} ORDER BY e.starts_on DESC, e.id`).all<EventRow>();
  return results.map((r) => summarize(r, today));
}

export async function getEvent(db: D1Database, id: string, today = todayJst()): Promise<EventSummary | null> {
  const r = await db.prepare(`${EVENT_SELECT} WHERE e.id = ?1`).bind(id).first<EventRow>();
  return r ? summarize(r, today) : null;
}

function cleanName(v: unknown): string {
  if (typeof v !== "string") throw new EventError("name がありません");
  const s = v.trim().replace(/\s+/g, " ");
  if (!s) throw new EventError("名前を入れてください");
  if (s.length > 80) throw new EventError("名前は 80 文字までです");
  return s;
}

function cleanDate(v: unknown, label: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !DATE_RE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new EventError(`${label}は YYYY-MM-DD で入れてください`);
  return v;
}

function checkRange(starts: string | null, ends: string | null, until: string | null): void {
  if (starts && ends && starts > ends) throw new EventError("終了日が開始日より前です");
  // 開催中に買った人の券がその場で期限切れにならないように、券の期限は開催日(終了日、無ければ開始日)以降にする
  const last = ends ?? starts;
  if (until && last && until < last) throw new EventError("券の期限が開催日より前です");
}

export async function createEvent(db: D1Database, input: EventInput, today = todayJst()): Promise<EventSummary> {
  const name = cleanName(input.name);
  const starts = cleanDate(input.starts_on, "開始日");
  const ends = cleanDate(input.ends_on, "終了日");
  const until = cleanDate(input.ticket_until, "券の期限");
  checkRange(starts, ends, until);
  let id: string;
  if (input.id === undefined || input.id === null || input.id === "") {
    id = `ev-${newId(6)}`;
  } else {
    if (typeof input.id !== "string" || !EVENT_ID_RE.test(input.id)) throw new EventError("ID は小文字の英数字とハイフン(41 文字まで)にしてください");
    id = input.id;
  }
  if (await db.prepare("SELECT 1 FROM events WHERE id = ?1").bind(id).first()) throw new EventError(`ID ${id} は既にあります`, 409);
  const from = input.copy_from ? await requireEvent(db, input.copy_from, "コピー元のイベント") : null;

  const stmts = [db.prepare("INSERT INTO events (id, name, starts_on, ends_on, ticket_until) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, name, starts, ends, until)];
  if (from) {
    stmts.push(
      db.prepare("INSERT INTO event_prices (event_id, variant_id, price_jpy) SELECT ?1, variant_id, price_jpy FROM event_prices WHERE event_id = ?2").bind(id, from.id),
    );
  }
  await db.batch(stmts);
  return (await getEvent(db, id, today))!;
}

export async function updateEvent(
  db: D1Database,
  id: string,
  patch: { name?: unknown; starts_on?: unknown; ends_on?: unknown; ticket_until?: unknown },
  today = todayJst(),
): Promise<EventSummary> {
  const cur = await requireEvent(db, id);
  const name = patch.name === undefined ? cur.name : cleanName(patch.name);
  const starts = patch.starts_on === undefined ? cur.starts_on : cleanDate(patch.starts_on, "開始日");
  const ends = patch.ends_on === undefined ? cur.ends_on : cleanDate(patch.ends_on, "終了日");
  const until = patch.ticket_until === undefined ? cur.ticket_until : cleanDate(patch.ticket_until, "券の期限");
  checkRange(starts, ends, until);
  await db.prepare("UPDATE events SET name = ?1, starts_on = ?2, ends_on = ?3, ticket_until = ?4 WHERE id = ?5").bind(name, starts, ends, until, id).run();
  return (await getEvent(db, id, today))!;
}

/** 購入の記録が 1 件でもある(取り消し済みを含む)イベントは消せない。集計と履歴が参照するため */
export async function deleteEvent(db: D1Database, id: string): Promise<void> {
  await requireEvent(db, id);
  const e = await getEvent(db, id);
  if (e?.has_purchases) throw new EventError("購入の記録(取り消し済みを含む)があるイベントは消せません", 409);
  if (await db.prepare("SELECT 1 FROM sales_entries WHERE event_id = ?1 LIMIT 1").bind(id).first()) throw new EventError("後から入れた売上があるイベントは消せません", 409);
  await db.batch([db.prepare("DELETE FROM event_prices WHERE event_id = ?1").bind(id), db.prepare("DELETE FROM events WHERE id = ?1").bind(id)]);
}

async function requireEvent(db: D1Database, id: string, label = "イベント"): Promise<EventSummary> {
  if (typeof id !== "string" || !EVENT_ID_RE.test(id)) throw new EventError(`${label}の ID が不正です`);
  const e = await getEvent(db, id);
  if (!e) throw new EventError(`${label}が見つかりません`, 404);
  return e;
}

type BookRow = { id: string; title: string; subtitle: string | null; event_label: string | null; cover_key: string | null; published_on: string | null };
type VariantRow = { id: string; book_id: string; kind: Kind; price_jpy: number | null; is_active: number };

export async function priceTable(db: D1Database, eventId: string, today = todayJst()): Promise<EventPriceTable> {
  const event = await requireEvent(db, eventId);
  const [books, variants, overrides, others] = await Promise.all([
    db.prepare("SELECT id, title, subtitle, event_label, cover_key, published_on FROM books WHERE is_active = 1 ORDER BY sort DESC, id").all<BookRow>(),
    db.prepare("SELECT id, book_id, kind, price_jpy, is_active FROM variants WHERE is_active = 1").all<VariantRow>(),
    db.prepare("SELECT variant_id, price_jpy FROM event_prices WHERE event_id = ?1").bind(eventId).all<{ variant_id: string; price_jpy: number }>(),
    db
      .prepare(
        `SELECT e.id, e.name, (SELECT COUNT(*) FROM event_prices ep WHERE ep.event_id = e.id) AS overrides
           FROM events e WHERE e.id != ?1 ORDER BY e.starts_on DESC, e.id`,
      )
      .bind(eventId)
      .all<{ id: string; name: string; overrides: number }>(),
  ]);
  const byBookKind = new Map<string, VariantRow>();
  for (const v of variants.results) byBookKind.set(`${v.book_id}/${v.kind}`, v);
  const over = new Map(overrides.results.map((o) => [o.variant_id, o.price_jpy]));
  return {
    event,
    // このイベントの時点でまだ出ていなかった本は並べない
    books: books.results.filter((b) => existedAt(b.published_on, event)).map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      event_label: b.event_label,
      cover_url: b.cover_key ? `/${b.cover_key.replace(/^\/+/, "")}` : null,
      cells: KINDS.map((kind) => {
        const v = byBookKind.get(`${b.id}/${kind}`) ?? null;
        const def = v?.price_jpy ?? null;
        const ov = v ? (over.get(v.id) ?? null) : null;
        return { kind, variant_id: v?.id ?? null, default_price_jpy: def, price_jpy: ov, effective_price_jpy: ov ?? def };
      }),
    })),
    other_events: others.results,
  };
}

function cleanPrice(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(/[,，\s]/g, "")) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX_PRICE) throw new EventError("価格は 0 以上の整数(円)で入れてください");
  return n;
}

/**
 * イベントの価格を入れ替える。price_jpy が数なら「このイベントの価格」として上書き、null なら上書きを消して既定に戻す。
 * 品目(variant)がまだ無い組み合わせに価格を入れたときは、既定 null の品目を作ってから上書きを入れる。
 */
export async function setEventPrices(db: D1Database, eventId: string, entries: unknown, today = todayJst()): Promise<EventPriceTable> {
  const event = await requireEvent(db, eventId);
  if (!Array.isArray(entries)) throw new EventError("prices がありません");
  if (entries.length > 500) throw new EventError("一度に入れられるのは 500 件までです");
  const { results: books } = await db.prepare("SELECT id, published_on FROM books WHERE is_active = 1").all<{ id: string; published_on: string | null }>();
  const bookIds = new Set(books.map((b) => b.id));
  const notYet = new Set(books.filter((b) => !existedAt(b.published_on, event)).map((b) => b.id));
  const { results: variants } = await db.prepare("SELECT id, book_id, kind, price_jpy, is_active FROM variants").all<VariantRow>();
  const byBookKind = new Map(variants.map((v) => [`${v.book_id}/${v.kind}`, v]));

  const stmts: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  for (const raw of entries as unknown[]) {
    const e = (raw ?? {}) as Record<string, unknown>;
    const bookId = String(e.book_id ?? "");
    const kind = e.kind as Kind;
    if (!bookIds.has(bookId)) throw new EventError(`本 ${bookId} がありません`, 404);
    if (!KINDS.includes(kind)) throw new EventError(`種類 ${String(e.kind)} が不正です`);
    const key = `${bookId}/${kind}`;
    if (seen.has(key)) throw new EventError(`${key} が重複しています`);
    seen.add(key);
    const price = cleanPrice(e.price_jpy);
    const v = byBookKind.get(key);
    if (price !== null && notYet.has(bookId)) throw new EventError(`本 ${bookId} は、このイベントの時点ではまだ出ていません`);
    if (price === null) {
      if (v) stmts.push(db.prepare("DELETE FROM event_prices WHERE event_id = ?1 AND variant_id = ?2").bind(event.id, v.id));
      continue;
    }
    let variantId = v?.id;
    if (!variantId) {
      variantId = `${bookId}-${kind}`;
      stmts.push(db.prepare("INSERT INTO variants (id, book_id, kind, price_jpy, is_active) VALUES (?1, ?2, ?3, NULL, 1)").bind(variantId, bookId, kind));
    }
    stmts.push(
      db
        .prepare("INSERT INTO event_prices (event_id, variant_id, price_jpy) VALUES (?1, ?2, ?3) ON CONFLICT(event_id, variant_id) DO UPDATE SET price_jpy = excluded.price_jpy")
        .bind(event.id, variantId, price),
    );
  }
  if (stmts.length) await db.batch(stmts);
  return priceTable(db, event.id, today);
}

/** 別のイベントの価格(上書き分)をそのまま写す。写す前にこのイベントの上書きは消す */
export async function copyEventPrices(db: D1Database, toId: string, fromId: unknown, today = todayJst()): Promise<EventPriceTable> {
  const to = await requireEvent(db, toId);
  if (typeof fromId !== "string") throw new EventError("コピー元を選んでください");
  const from = await requireEvent(db, fromId, "コピー元のイベント");
  if (from.id === to.id) throw new EventError("同じイベントからはコピーできません");
  await db.batch([
    db.prepare("DELETE FROM event_prices WHERE event_id = ?1").bind(to.id),
    db.prepare("INSERT INTO event_prices (event_id, variant_id, price_jpy) SELECT ?1, variant_id, price_jpy FROM event_prices WHERE event_id = ?2").bind(to.id, from.id),
  ]);
  return priceTable(db, to.id, today);
}
