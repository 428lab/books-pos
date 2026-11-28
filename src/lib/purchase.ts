/** 購入の記録と券の発行(POS の確定で呼ぶ) */
import { type Bindings, maxDownloadsPerBook, ticketTtlSeconds } from "../env";
import { existedAt, ticketExpiry } from "./events";
import { newId } from "./id";
import { currentKeyId, getKeyRing } from "./keys";
import { issueTicketUrl } from "./sign";
import { ebookBookIds } from "./ticket";

export type PaymentMethod = "cash" | "paypay" | "tbf_postpay" | "other";
export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "paypay", "tbf_postpay", "other"];

export type PurchaseInput = {
  event_id: string;
  payment_method: PaymentMethod;
  items: { variant_id: string; quantity: number }[];
  client_id?: string | null;
  note?: string | null;
  created_by?: string | null;
};

export type IssuedTicket = { token: string; exp: number; key_id: string; url: string; path: string };

export type PurchaseResult = {
  purchase_id: string;
  total_jpy: number;
  created_at: number;
  ticket: IssuedTicket | null;
  /** client_id が既にあって、新しく作らず既存を返したとき true */
  duplicate: boolean;
};

export class PurchaseError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

type VariantRow = { id: string; kind: "paper" | "ebook" | "set"; price_jpy: number | null; is_active: number; book_id: string; published_on: string | null };

export async function createPurchase(env: Bindings, input: PurchaseInput, baseUrl: string, now: number): Promise<PurchaseResult> {
  if (!PAYMENT_METHODS.includes(input.payment_method)) throw new PurchaseError("決済手段が不正です");
  if (!Array.isArray(input.items) || input.items.length === 0) throw new PurchaseError("品目がありません");

  // 同じ client_id の送信は 1 回目の結果を返す(オフラインキューの再送対策)
  if (input.client_id) {
    const existing = await findByClientId(env, input.client_id, baseUrl);
    if (existing) return existing;
  }

  const event = await env.DB.prepare("SELECT id, starts_on, ends_on, ticket_until FROM events WHERE id = ?1")
    .bind(input.event_id)
    .first<{ id: string; starts_on: string | null; ends_on: string | null; ticket_until: string | null }>();
  if (!event) throw new PurchaseError("イベントが見つかりません", 404);

  // 数量をまとめ、価格はクライアントを信じず DB から引く。イベントごとの価格(event_prices)があればそれ、無ければ既定(variants.price_jpy)
  const qtyByVariant = new Map<string, number>();
  for (const it of input.items) {
    if (typeof it.variant_id !== "string" || !Number.isInteger(it.quantity) || it.quantity <= 0 || it.quantity > 99) {
      throw new PurchaseError("数量が不正です");
    }
    qtyByVariant.set(it.variant_id, (qtyByVariant.get(it.variant_id) ?? 0) + it.quantity);
  }
  const ids = [...qtyByVariant.keys()];
  const placeholders = ids.map((_, i) => `?${i + 1}`).join(", ");
  const { results: variants } = await env.DB.prepare(
    `SELECT v.id, v.kind, COALESCE(ep.price_jpy, v.price_jpy) AS price_jpy, v.is_active, v.book_id, b.published_on
       FROM variants v JOIN books b ON b.id = v.book_id
       LEFT JOIN event_prices ep ON ep.variant_id = v.id AND ep.event_id = ?${ids.length + 1}
      WHERE v.id IN (${placeholders})`,
  )
    .bind(...ids, input.event_id)
    .all<VariantRow>();
  const byId = new Map(variants.map((v) => [v.id, v]));
  for (const id of ids) {
    const v = byId.get(id);
    if (!v || !v.is_active) throw new PurchaseError(`品目 ${id} は扱っていません`, 404);
    // 過去のイベントに、その後に出た本の購入を記録しない
    if (!existedAt(v.published_on, event)) throw new PurchaseError(`品目 ${id} の本は、このイベントの時点ではまだ出ていません`);
    if (v.price_jpy === null) throw new PurchaseError(`品目 ${id} はこのイベントでは価格が未定です`);
  }

  const purchaseId = newId();
  let total = 0;
  const ebookBooks: string[] = []; // 電子版を含む本(券の URL の b= に載せる)
  const itemStmts = [];
  for (const id of ids) {
    const v = byId.get(id)!;
    const qty = qtyByVariant.get(id)!;
    total += v.price_jpy! * qty;
    if (v.kind !== "paper" && !ebookBooks.includes(v.book_id)) ebookBooks.push(v.book_id);
    itemStmts.push(
      env.DB.prepare("INSERT INTO purchase_items (purchase_id, variant_id, quantity, unit_price_jpy) VALUES (?1, ?2, ?3, ?4)").bind(
        purchaseId,
        id,
        qty,
        v.price_jpy,
      ),
    );
  }

  const stmts = [
    env.DB.prepare(
      `INSERT INTO purchases (id, event_id, payment_method, total_jpy, note, created_by, created_at, client_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    ).bind(purchaseId, input.event_id, input.payment_method, total, input.note ?? null, input.created_by ?? null, now, input.client_id ?? null),
    ...itemStmts,
  ];

  let ticket: IssuedTicket | null = null;
  if (ebookBooks.length > 0) {
    // 券の期限はイベントのもの(日本時間のその日の終わり)。無ければ購入から TICKET_TTL_DAYS 日。
    // 期限を過ぎたイベントで券を出すと、お客さまが開いた時点で 410 になるので、ここで断る(購入は記録しない)
    const exp = ticketExpiry(event, now, ticketTtlSeconds(env));
    if (exp <= now) {
      throw new PurchaseError(`このイベントの券の期限(${event.ticket_until!.replace(/-/g, "/")})を過ぎています。「イベントと価格」で期限を直してください`);
    }
    const token = newId();
    const keyId = currentKeyId(env);
    const ring = await getKeyRing(env);
    const issued = await issueTicketUrl(ring, keyId, baseUrl, token, exp, ebookBooks);
    stmts.push(
      env.DB.prepare(
        `INSERT INTO tokens (id, purchase_id, exp, key_id, max_downloads_per_book, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      ).bind(token, purchaseId, exp, Number(keyId), maxDownloadsPerBook(env), now),
    );
    ticket = { token, exp, key_id: keyId, url: issued.url, path: issued.path };
  }

  try {
    await env.DB.batch(stmts);
  } catch (e) {
    // client_id の UNIQUE 違反 = 同時に同じ送信が来た。既存を返す
    if (input.client_id && String(e).includes("UNIQUE")) {
      const existing = await findByClientId(env, input.client_id, baseUrl);
      if (existing) return existing;
    }
    throw e;
  }

  return { purchase_id: purchaseId, total_jpy: total, created_at: now, ticket, duplicate: false };
}

async function findByClientId(env: Bindings, clientId: string, baseUrl: string): Promise<PurchaseResult | null> {
  const p = await env.DB.prepare("SELECT id, total_jpy, created_at FROM purchases WHERE client_id = ?1")
    .bind(clientId)
    .first<{ id: string; total_jpy: number; created_at: number }>();
  if (!p) return null;
  const ticket = await activeTicketFor(env, p.id, baseUrl);
  return { purchase_id: p.id, total_jpy: p.total_jpy, created_at: p.created_at, ticket, duplicate: true };
}

/** 購入に紐づく有効な券(あれば)の URL を組み直す。署名は保存せず、毎回同じ鍵で作る */
export async function activeTicketFor(env: Bindings, purchaseId: string, baseUrl: string): Promise<IssuedTicket | null> {
  const t = await env.DB.prepare(
    "SELECT id, exp, key_id FROM tokens WHERE purchase_id = ?1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1",
  )
    .bind(purchaseId)
    .first<{ id: string; exp: number; key_id: number }>();
  if (!t) return null;
  const ring = await getKeyRing(env);
  const keyId = String(t.key_id);
  const issued = await issueTicketUrl(ring, keyId, baseUrl, t.id, t.exp, await ebookBookIds(env.DB, purchaseId));
  return { token: t.id, exp: t.exp, key_id: keyId, url: issued.url, path: issued.path };
}

/** 直前の購入の取り消し。行は消さず voided_at を付け、券を失効させる */
export async function voidPurchase(env: Bindings, purchaseId: string, now: number, reason?: string | null): Promise<boolean> {
  const p = await env.DB.prepare("SELECT id, voided_at, note FROM purchases WHERE id = ?1")
    .bind(purchaseId)
    .first<{ id: string; voided_at: number | null; note: string | null }>();
  if (!p) return false;
  if (p.voided_at !== null) return true;
  const note = [p.note, reason ? `取り消し: ${reason}` : "取り消し"].filter(Boolean).join(" / ");
  await env.DB.batch([
    env.DB.prepare("UPDATE purchases SET voided_at = ?1, note = ?2 WHERE id = ?3").bind(now, note, purchaseId),
    env.DB.prepare("UPDATE tokens SET revoked_at = ?1 WHERE purchase_id = ?2 AND revoked_at IS NULL").bind(now, purchaseId),
  ]);
  return true;
}
