import { env } from "cloudflare:test";
import { importHmacKey, sign } from "../src/lib/sign";

export const TEST_KEY_RAW: Record<string, string> = {
  "1": "0123456789abcdef0123456789abcdef",
  "2": "fedcba9876543210fedcba9876543210",
};

export async function testKey(id = "1"): Promise<CryptoKey> {
  return importHmacKey(new TextEncoder().encode(TEST_KEY_RAW[id]!));
}

export async function signedPath(token: string, exp: number, keyId = "1", signWithKey = keyId): Promise<string> {
  const sig = await sign(await testKey(signWithKey), token, exp);
  return `/d/${token}?exp=${exp}&k=${keyId}&sig=${sig}`;
}

export const NOW = Math.floor(Date.now() / 1000);
export const PDF_BYTES = new TextEncoder().encode("%PDF-1.4\n% test file\n%%EOF\n");

/** 本 2 冊とイベントを入れる。品目は 紙+電子(set)と 電子(ebook)。tbf21-paper は紙のみを廃止する前の品目(無効)で、過去の記録のテストに使う。前のテストの残りは消してから入れる */
export async function seedCatalog() {
  await env.DB.batch(
    ["code_attempts", "downloads", "mail_log", "tokens", "purchase_items", "purchases", "sales_entries", "event_prices", "variants", "books", "events"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
  await env.DB.batch([
    env.DB.prepare("INSERT INTO events (id, name, starts_on, ends_on) VALUES ('ev1', 'テストイベント', '2026-11-23', '2026-11-23')"),
    env.DB.prepare(
      "INSERT INTO books (id, slug, title, subtitle, event_label, event_no, cover_key, pdf_key, sort) VALUES ('tbf21', 'tbf21', '未来を掴め', NULL, '技術書典21', 21, 'covers/tbf21.png', 'pdf/tbf21.pdf', 21)",
    ),
    env.DB.prepare(
      "INSERT INTO books (id, slug, title, subtitle, event_label, event_no, cover_key, pdf_key, sort) VALUES ('tbf20', 'tbf20', 'More 分散型SNS', NULL, '技術書典20', 20, NULL, 'pdf/tbf20.pdf', 20)",
    ),
    env.DB.prepare("INSERT INTO variants (id, book_id, kind, price_jpy, is_active) VALUES ('tbf21-paper', 'tbf21', 'paper', 1500, 0)"),
    env.DB.prepare("INSERT INTO variants (id, book_id, kind, price_jpy) VALUES ('tbf21-ebook', 'tbf21', 'ebook', 1000)"),
    env.DB.prepare("INSERT INTO variants (id, book_id, kind, price_jpy) VALUES ('tbf21-set', 'tbf21', 'set', 1500)"),
    env.DB.prepare("INSERT INTO variants (id, book_id, kind, price_jpy) VALUES ('tbf20-ebook', 'tbf20', 'ebook', 500)"),
    env.DB.prepare("INSERT INTO variants (id, book_id, kind, price_jpy) VALUES ('tbf20-set', 'tbf20', 'set', NULL)"),
  ]);
  await env.FILES.put("pdf/tbf21.pdf", PDF_BYTES, { httpMetadata: { contentType: "application/pdf" } });
}

export type SeedTicketOptions = {
  token?: string;
  purchaseId?: string;
  exp?: number;
  keyId?: number;
  max?: number;
  revokedAt?: number | null;
  voidedAt?: number | null;
  /** 紙だけの購入にする(紙のみを廃止する前の記録。落とせる本が無い券の検証用) */
  paperOnly?: boolean;
};

/** tbf21 電子版を買った購入と券を 1 つ入れる */
export async function seedTicket(o: SeedTicketOptions = {}) {
  const token = o.token ?? "abcdefghjk";
  const purchaseId = o.purchaseId ?? "pppppppppp";
  const exp = o.exp ?? NOW + 365 * 86400;
  const keyId = o.keyId ?? 1;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO purchases (id, event_id, payment_method, total_jpy, created_at, voided_at, client_id) VALUES (?1, 'ev1', 'cash', 1000, ?2, ?3, ?4)",
    ).bind(purchaseId, NOW, o.voidedAt ?? null, `client-${purchaseId}`),
    env.DB.prepare("INSERT INTO purchase_items (purchase_id, variant_id, quantity, unit_price_jpy) VALUES (?1, ?2, 1, 1000)").bind(
      purchaseId,
      o.paperOnly ? "tbf21-paper" : "tbf21-ebook",
    ),
    env.DB.prepare(
      "INSERT INTO tokens (id, purchase_id, exp, key_id, max_downloads_per_book, revoked_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    ).bind(token, purchaseId, exp, keyId, o.max ?? 5, o.revokedAt ?? null, NOW),
  ]);
  return { token, purchaseId, exp, keyId: String(keyId), path: await signedPath(token, exp, String(keyId)) };
}

export async function downloadCount(token: string, bookId = "tbf21"): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM downloads WHERE token_id = ?1 AND book_id = ?2").bind(token, bookId).first<{ n: number }>();
  return row?.n ?? 0;
}
