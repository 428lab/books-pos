/**
 * 券の署名(docs/spec.md「署名付き URL」)。
 *
 *   /d/{token}?exp={unixtime}&k={keyId}&sig={sig}
 *   sig = base64url( HMAC-SHA256( keys[keyId], token + "|" + exp ) ) の先頭 22 文字(128 bit)
 *
 * ここでは署名の発行と検証だけを扱う。DB(失効・回数)は lib/ticket.ts が見る。
 */
import { ID_RE } from "./id";

export type KeyRing = Map<string, CryptoKey>;

export const SIG_LENGTH = 22;
const SIG_RE = /^[A-Za-z0-9_-]{22}$/;
const EXP_RE = /^\d{1,12}$/;
const KEY_ID_RE = /^\d{1,6}$/;

const enc = new TextEncoder();

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of u8) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64 と base64url のどちらも受ける */
export function base64Decode(s: string): Uint8Array {
  const norm = s.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function importHmacKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

/** SIGNING_KEYS(JSON {"1":"<base64>"})を鍵束に読む。形が崩れていれば投げる */
export async function loadKeyRing(json: string): Promise<KeyRing> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("SIGNING_KEYS が JSON として読めません");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error('SIGNING_KEYS は {"<世代番号>":"<base64>"} の形にしてください');
  }
  const ring: KeyRing = new Map();
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!KEY_ID_RE.test(id)) throw new Error(`SIGNING_KEYS の世代番号 "${id}" は数字にしてください`);
    if (typeof value !== "string") throw new Error(`SIGNING_KEYS の鍵 ${id} が文字列ではありません`);
    const raw = base64Decode(value);
    if (raw.length < 32) throw new Error(`SIGNING_KEYS の鍵 ${id} が短すぎます(32 バイト以上)`);
    ring.set(id, await importHmacKey(raw));
  }
  if (ring.size === 0) throw new Error("SIGNING_KEYS に鍵がありません");
  return ring;
}

export function signingInput(token: string, exp: number): Uint8Array {
  return enc.encode(`${token}|${exp}`);
}

export async function sign(key: CryptoKey, token: string, exp: number): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", key, signingInput(token, exp) as BufferSource);
  return base64url(mac).slice(0, SIG_LENGTH);
}

/** 長さの違いも含めて、入力の内容に依存しない時間で比較する */
export function timingSafeEqualString(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const n = Math.max(ab.length, bb.length);
  for (let i = 0; i < n; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

export type TicketQuery = {
  token: string;
  exp: string | null | undefined;
  k: string | null | undefined;
  sig: string | null | undefined;
};

export type SignatureFailure = "format" | "expired" | "unknown_key" | "bad_signature";

export type SignatureCheck =
  | { ok: true; token: string; exp: number; keyId: string }
  | { ok: false; reason: SignatureFailure };

/**
 * URL のパラメータだけで済む検証。順番は 形式 → 期限 → 署名。
 * DB を引く前に落とせるものはここで落とす。
 */
export async function checkSignature(ring: KeyRing, q: TicketQuery, now: number): Promise<SignatureCheck> {
  if (!ID_RE.test(q.token)) return { ok: false, reason: "format" };
  if (!q.exp || !EXP_RE.test(q.exp)) return { ok: false, reason: "format" };
  if (!q.k || !KEY_ID_RE.test(q.k)) return { ok: false, reason: "format" };
  if (!q.sig || !SIG_RE.test(q.sig)) return { ok: false, reason: "format" };

  const exp = Number(q.exp);
  if (!(exp > now)) return { ok: false, reason: "expired" };

  const key = ring.get(q.k);
  if (!key) return { ok: false, reason: "unknown_key" };
  const expected = await sign(key, q.token, exp);
  if (!timingSafeEqualString(expected, q.sig)) return { ok: false, reason: "bad_signature" };

  return { ok: true, token: q.token, exp, keyId: q.k };
}

const BOOK_ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

/**
 * 券のパス。books を渡すと末尾に b=<買った本の id をカンマ区切り> を足す。
 * b は URL を見れば何の券か分かるための手がかりで、署名には含めない。
 * サーバーは権限の判断に使わず、落とせる本は必ず DB(purchase_items)から引く。
 */
export function buildTicketPath(token: string, exp: number, keyId: string, sig: string, books: readonly string[] = []): string {
  const p = new URLSearchParams({ exp: String(exp), k: keyId, sig });
  const b = books.filter((id) => BOOK_ID_RE.test(id));
  return `/d/${token}?${p.toString()}${b.length ? `&b=${b.join(",")}` : ""}`;
}

export function buildTicketUrl(base: string, token: string, exp: number, keyId: string, sig: string, books: readonly string[] = []): string {
  return new URL(buildTicketPath(token, exp, keyId, sig, books), base).toString();
}

/** いまの世代の鍵で署名して URL を組む */
export async function issueTicketUrl(
  ring: KeyRing,
  currentKeyId: string,
  base: string,
  token: string,
  exp: number,
  books: readonly string[] = [],
): Promise<{ url: string; path: string; sig: string }> {
  const key = ring.get(currentKeyId);
  if (!key) throw new Error(`SIGNING_KEY_CURRENT=${currentKeyId} の鍵が SIGNING_KEYS にありません`);
  const sig = await sign(key, token, exp);
  return { url: buildTicketUrl(base, token, exp, currentKeyId, sig, books), path: buildTicketPath(token, exp, currentKeyId, sig, books), sig };
}
