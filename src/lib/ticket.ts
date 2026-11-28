/**
 * 券の検証(署名 + DB)。
 * 順番: 形式 → 期限 → 署名 → tokens にあり失効していない → 購入が存在し取り消されていない。
 * 署名は偽造を防ぎ、DB は失効と回数制限を可能にする。どちらか片方では完結させない。
 */
import type { Bindings } from "../env";
import { getKeyRing } from "./keys";
import { checkSignature, type SignatureFailure, type TicketQuery } from "./sign";

export type TicketRow = {
  id: string;
  purchase_id: string;
  exp: number;
  key_id: number;
  max_downloads_per_book: number;
  revoked_at: number | null;
  created_at: number;
  purchase_voided_at: number | null;
  event_name: string;
  purchase_created_at: number;
};

export type TicketFailure = SignatureFailure | "not_found" | "revoked";

export type ResolvedTicket =
  | { ok: true; ticket: TicketRow; keyId: string }
  | { ok: false; reason: TicketFailure };

export async function resolveTicket(env: Bindings, q: TicketQuery, now: number): Promise<ResolvedTicket> {
  const ring = await getKeyRing(env);
  const sig = await checkSignature(ring, q, now);
  if (!sig.ok) return sig;

  const row = await env.DB.prepare(
    `SELECT t.id, t.purchase_id, t.exp, t.key_id, t.max_downloads_per_book, t.revoked_at, t.created_at,
            p.voided_at AS purchase_voided_at, p.created_at AS purchase_created_at, e.name AS event_name
       FROM tokens t
       JOIN purchases p ON p.id = t.purchase_id
       JOIN events e ON e.id = p.event_id
      WHERE t.id = ?1`,
  )
    .bind(sig.token)
    .first<TicketRow>();

  if (!row) return { ok: false, reason: "not_found" };
  if (row.revoked_at !== null) return { ok: false, reason: "revoked" };
  if (row.purchase_voided_at !== null) return { ok: false, reason: "revoked" };
  // URL の exp と鍵世代が DB の記録と食い違う券は出していないので、署名が通っても弾く
  if (row.exp !== sig.exp || String(row.key_id) !== sig.keyId) return { ok: false, reason: "bad_signature" };

  return { ok: true, ticket: row, keyId: sig.keyId };
}

/**
 * 失敗の種類(画面の出し分けに使う)。
 * invalid: 署名が合わない(URL が書き換えられた・鍵世代が違う・DB の記録と食い違う)。403
 * broken: URL の形が崩れている(途中で切れた、パラメータが無い)。404
 * not_found: 署名は正しいが券の記録が無い。404
 * expired / revoked: 期限切れ・失効・購入の取り消し。410
 */
export type FailureKind = "invalid" | "broken" | "not_found" | "expired" | "revoked";

export type FailureView = { status: 403 | 404 | 410; kind: FailureKind; title: string; detail: string };

/**
 * 失敗理由を HTTP の状態と購入者向けの文言にする。
 * 「書き換えられた URL(無効)」と「切れた URL(形が違う)」は言い分ける(直し方が違うため)。それ以上の細かい理由は外に出さない。
 * 署名の検証は DB を引く前に済むので、無効と答えても券の有無は漏れない。
 */
export function describeFailure(reason: TicketFailure): FailureView {
  switch (reason) {
    case "bad_signature":
    case "unknown_key":
      return { status: 403, kind: "invalid", title: "この URL は無効です", detail: "URL が書き換えられているか、正しくコピーされていません。この URL ではダウンロードできません。" };
    case "format":
      return { status: 404, kind: "broken", title: "URL が正しくありません", detail: "URL が途中で切れているか、形が違います。" };
    case "expired":
      return { status: 410, kind: "expired", title: "この券は期限切れです", detail: "ダウンロード期限を過ぎています。再発行が必要なときは四谷ラボまでご連絡ください。" };
    case "revoked":
      return { status: 410, kind: "revoked", title: "この券は無効になりました", detail: "再発行や取り消しにより、この URL は使えなくなっています。" };
    case "not_found":
      return { status: 404, kind: "not_found", title: "券が見つかりません", detail: "この URL の券の記録がありません。再発行が必要なときは四谷ラボまでご連絡ください。" };
  }
}

export type DownloadableBook = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  event_label: string | null;
  cover_key: string | null;
  pdf_key: string | null;
  downloaded: number;
};

/** 券で落とせる本(電子かセットを含む品目)と、この券でのダウンロード済み回数 */
export async function listDownloadableBooks(db: D1Database, ticketId: string, purchaseId: string): Promise<DownloadableBook[]> {
  const { results } = await db
    .prepare(
      `SELECT b.id, b.slug, b.title, b.subtitle, b.event_label, b.cover_key, b.pdf_key,
              (SELECT COUNT(*) FROM downloads d WHERE d.token_id = ?1 AND d.book_id = b.id) AS downloaded
         FROM purchase_items pi
         JOIN variants v ON v.id = pi.variant_id
         JOIN books b ON b.id = v.book_id
        WHERE pi.purchase_id = ?2 AND v.kind IN ('ebook', 'set')
        GROUP BY b.id
        ORDER BY b.sort DESC, b.id`,
    )
    .bind(ticketId, purchaseId)
    .all<DownloadableBook>();
  return results;
}

/** 購入に含まれる電子版(電子かセット)の本の id。券の URL の b= に載せる */
export async function ebookBookIds(db: D1Database, purchaseId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT b.id, b.sort
         FROM purchase_items pi
         JOIN variants v ON v.id = pi.variant_id
         JOIN books b ON b.id = v.book_id
        WHERE pi.purchase_id = ?1 AND v.kind IN ('ebook', 'set')
        ORDER BY b.sort DESC, b.id`,
    )
    .bind(purchaseId)
    .all<{ id: string; sort: number }>();
  return results.map((r) => r.id);
}
