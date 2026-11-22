/**
 * ダウンロードコード。券のトークン(10 文字)を人が読み上げ・手入力できる形で扱う。
 * 入力されたコードは DB で引き、署名付き URL を組み直して /d/ に送る。守りは /d/ 側の検証がそのまま効く。
 * トークンは推測できない値(約 49 bit)だが、総当たりを嫌って失敗回数で受け付けを止める。
 */
import type { Bindings } from "../env";
import { ID_RE } from "./id";
import { getKeyRing } from "./keys";
import { buildTicketPath, sign } from "./sign";
import { ebookBookIds } from "./ticket";

export type CodeFormError = "invalid" | "not_found" | "limit";
/** トップページのコード入力欄の状態。value は入力をそのまま返して直せるようにする */
export type CodeForm = { value: string; error: CodeFormError | null };

/** この時間に(CODE_WINDOW_SEC 秒)この回数(CODE_MAX_FAILURES)失敗した IP は受け付けない */
export const CODE_MAX_FAILURES = 10;
export const CODE_WINDOW_SEC = 15 * 60;

/** 表示用: vzeckq7dmk → vzeck-q7dmk */
export function formatCode(token: string): string {
  return `${token.slice(0, 5)}-${token.slice(5)}`;
}

/** 入力の正規化: 全角→半角、大文字→小文字、ハイフンや空白を除く。トークンの形でなければ null */
export function normalizeCode(input: string): string | null {
  const s = input.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
  return ID_RE.test(s) ? s : null;
}

export type CodeLookup = { ok: true; path: string } | { ok: false; error: CodeFormError };

export async function countCodeFailures(db: D1Database, ipHash: string, since: number): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM code_attempts WHERE ip_hash = ?1 AND attempted_at >= ?2")
    .bind(ipHash, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function recordFailure(db: D1Database, ipHash: string | null, now: number): Promise<void> {
  if (!ipHash) return;
  await db.batch([
    db.prepare("INSERT INTO code_attempts (ip_hash, attempted_at) VALUES (?1, ?2)").bind(ipHash, now),
    // 古い記録はついでに消す(1 日より前)
    db.prepare("DELETE FROM code_attempts WHERE attempted_at < ?1").bind(now - 86400),
  ]);
}

/**
 * コードから署名付き URL のパスを組み直す。
 * 失効・期限切れの券もここでは弾かず /d/ に送る(そこで 410 の案内が出る)。
 */
export async function resolveCode(env: Bindings, raw: string, ipHash: string | null, now: number): Promise<CodeLookup> {
  if (ipHash && (await countCodeFailures(env.DB, ipHash, now - CODE_WINDOW_SEC)) >= CODE_MAX_FAILURES) {
    return { ok: false, error: "limit" };
  }
  const token = normalizeCode(raw);
  if (!token) {
    await recordFailure(env.DB, ipHash, now);
    return { ok: false, error: "invalid" };
  }
  const row = await env.DB.prepare("SELECT id, purchase_id, exp, key_id FROM tokens WHERE id = ?1")
    .bind(token)
    .first<{ id: string; purchase_id: string; exp: number; key_id: number }>();
  if (!row) {
    await recordFailure(env.DB, ipHash, now);
    return { ok: false, error: "not_found" };
  }
  const key = (await getKeyRing(env)).get(String(row.key_id));
  if (!key) return { ok: false, error: "not_found" }; // 鍵を捨てた世代の券。再発行が要る
  const sig = await sign(key, row.id, row.exp);
  const books = await ebookBookIds(env.DB, row.purchase_id);
  return { ok: true, path: buildTicketPath(row.id, row.exp, String(row.key_id), sig, books) };
}
