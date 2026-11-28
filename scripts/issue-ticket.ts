#!/usr/bin/env node
/**
 * コマンドで券(署名付き URL + QR)を発行する。POS を通さず、見本誌・寄贈・サポート対応などで電子版を渡すためのもの。
 *
 *   node scripts/issue-ticket.ts --local  --books tbf21,tbf20 --days 30
 *   node scripts/issue-ticket.ts --remote --all --until 2027-12-31 --max 0 --note "見本誌"
 *
 * オプション
 *   --local | --remote      どの D1 と鍵を使うか(既定 --local)。--remote は本番 D1 に購入と券の行を作る
 *   --books a,b,c | --all   渡す本の id(電子版の品目と PDF がある本)。--all は公開中の全部
 *   --days N | --until YYYY-MM-DD   期限(省略すると --event のイベントの券の期限、それも無ければ 365 日。--until は日本時間のその日の終わりまで)
 *   --max N                 本ごとのダウンロード上限(既定 5。0 で無制限)
 *   --event ID              購入を紐づけるイベント(既定 other)
 *   --note TEXT             購入の note(既定「コマンドで発行」)。集計には「その他 ¥0」の購入として載る
 *   --base-url URL          券の URL の基点(既定: --local は http://localhost:8787、--remote は https://books.428lab.net)
 *   --out DIR               QR とメモの出力先(既定 tickets/。gitignore 済み)。印刷用の PDF は scripts/print-tickets.ts で
 *   --dry-run               D1 に書かず、流す SQL と URL を表示するだけ(署名は本物)
 *
 * 鍵: --local は .dev.vars、--remote は .secrets/signing-production.env(SIGNING_KEYS と SIGNING_KEY_CURRENT。本番の secret と同じ値)。
 * 署名の計算は src/lib/sign.ts と同じ(HMAC-SHA256("token|exp") の base64url 先頭 22 文字)。
 * Node から Worker のモジュールをそのまま読み込めないので、ここに同じ式を書いている(test/download.test.ts と scripts の疎通確認で一致を見る)。
 */
import { spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DB_NAME = "books-db";
const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const DEFAULT_BASE = { local: "http://localhost:8787", remote: "https://books.428lab.net" };

function fail(msg: string): never {
  console.error(`issue-ticket: ${msg}`);
  process.exit(1);
}

// ---------- 引数 ----------
type Args = {
  mode: "local" | "remote";
  books: string[] | "all";
  /** --days / --until で決めた期限。省略時は null(イベントの券の期限か 365 日に従う) */
  expArg: number | null;
  max: number;
  event: string;
  note: string;
  baseUrl: string;
  out: string;
  dryRun: boolean;
};

function parseArgs(argv: string[]): Args {
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const has = (name: string) => argv.includes(name);
  const mode: Args["mode"] = has("--remote") ? "remote" : "local";
  const all = has("--all");
  const booksArg = get("--books");
  if (!all && !booksArg) fail("--books a,b,c か --all を指定してください");
  const books: Args["books"] = all ? "all" : booksArg!.split(",").map((s) => s.trim()).filter(Boolean);
  if (books !== "all" && books.some((b) => !/^[a-z0-9][a-z0-9-]{0,40}$/.test(b))) fail("--books の id が不正です");

  const now = Math.floor(Date.now() / 1000);
  let expArg: number | null = null;
  const until = get("--until");
  const days = get("--days");
  if (until && days) fail("--days と --until は同時に指定できません");
  if (until) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) fail("--until は YYYY-MM-DD で指定してください");
    expArg = endOfDayJst(until);
    if (!Number.isFinite(expArg)) fail("--until の日付が読めません");
  } else if (days !== undefined) {
    const d = Number(days);
    if (!Number.isInteger(d) || d <= 0 || d > 3650) fail("--days は 1〜3650 の整数にしてください");
    expArg = now + d * 86400;
  }
  if (expArg !== null && expArg <= now) fail("期限が過去です");

  const max = get("--max") === undefined ? 5 : Number(get("--max"));
  if (!Number.isInteger(max) || max < 0 || max > 100000) fail("--max は 0(無制限)以上の整数にしてください");

  const event = get("--event") ?? "other";
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(event)) fail("--event の id が不正です");
  const note = (get("--note") ?? "コマンドで発行").slice(0, 500);
  const baseUrl = (get("--base-url") ?? DEFAULT_BASE[mode]).replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+$/.test(baseUrl)) fail("--base-url はスキームとホストだけにしてください(例: https://books.428lab.net)");
  return { mode, books, expArg, max, event, note, baseUrl, out: resolve(ROOT, get("--out") ?? "tickets"), dryRun: has("--dry-run") };
}

/** 'YYYY-MM-DD' の日本時間での終わり(src/lib/events.ts の endOfDayJst と同じ) */
function endOfDayJst(date: string): number {
  return Math.floor(Date.parse(`${date}T23:59:59+09:00`) / 1000);
}

// ---------- 鍵(src/lib/sign.ts と同じ計算) ----------
function readEnvFile(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    out[m[1]!] = m[2]!.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return out;
}

function loadSigningKey(mode: Args["mode"]): { keyId: string; key: Buffer } {
  const file = mode === "local" ? join(ROOT, ".dev.vars") : join(ROOT, ".secrets/signing-production.env");
  if (!existsSync(file)) {
    fail(
      mode === "local"
        ? ".dev.vars がありません(.dev.vars.example をコピーして鍵を入れてください)"
        : ".secrets/signing-production.env がありません。本番の SIGNING_KEYS と SIGNING_KEY_CURRENT を同じ形式で置いてください(README「コマンドで券を発行する」)",
    );
  }
  const env = readEnvFile(file);
  const keyId = env.SIGNING_KEY_CURRENT?.trim();
  if (!keyId || !/^\d{1,6}$/.test(keyId)) fail(`${file} の SIGNING_KEY_CURRENT が読めません`);
  let ring: Record<string, string>;
  try {
    ring = JSON.parse(env.SIGNING_KEYS ?? "");
  } catch {
    fail(`${file} の SIGNING_KEYS が JSON として読めません`);
  }
  const b64 = ring![keyId];
  if (!b64) fail(`SIGNING_KEYS に世代 ${keyId} の鍵がありません`);
  const key = Buffer.from(b64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (key.length < 32) fail("鍵が短すぎます(32 バイト以上)");
  return { keyId, key };
}

function sign(key: Buffer, token: string, exp: number): string {
  return createHmac("sha256", key).update(`${token}|${exp}`).digest("base64url").slice(0, 22);
}

function newId(): string {
  let out = "";
  while (out.length < 10) {
    for (const b of randomBytes(20)) {
      if (b >= 248) continue; // 31 × 8。偏りをなくすために捨てる
      out += ID_ALPHABET[b % ID_ALPHABET.length];
      if (out.length === 10) break;
    }
  }
  return out;
}

const q = (v: string | number | null): string => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`);

// ---------- D1 ----------
function d1<T>(mode: Args["mode"], sql: string): T[] {
  // --file は本番では取り込み扱いになり結果の行が返らないので、--command で渡す(シェルを通さないので引用の心配はない)
  {
    const r = spawnSync("npx", ["wrangler", "d1", "execute", DB_NAME, `--${mode}`, "--json", "--command", sql], { cwd: ROOT, encoding: "utf8" });
    if (r.status !== 0) fail(`wrangler d1 execute が失敗しました\n${(r.stderr || r.stdout).slice(-800)}`);
    // --remote では JSON の前に進み具合の行("├ Checking..." など)が出るので、JSON の始まりから読む
    const lines = r.stdout.split("\n");
    const start = lines.findIndex((l) => /^\s*[\[{]/.test(l));
    if (start < 0) fail(`wrangler d1 execute の出力が読めません\n${r.stdout.slice(-400)}`);
    const parsed = JSON.parse(lines.slice(start).join("\n")) as { results: T[] }[];
    return parsed.flatMap((p) => p.results ?? []);
  }
}

type BookRow = { id: string; title: string; pdf_key: string | null; variant_id: string | null };

async function main(): Promise<void> {
  const a = parseArgs(process.argv.slice(2));
  const { keyId, key } = loadSigningKey(a.mode);

  // 本とイベントを確認する(電子版の品目と PDF がある本だけ渡せる)
  const where = a.books === "all" ? "1 = 1" : `b.id IN (${a.books.map((b) => q(b)).join(", ")})`;
  const rows = d1<BookRow>(
    a.mode,
    `SELECT b.id, b.title, b.pdf_key, v.id AS variant_id FROM books b LEFT JOIN variants v ON v.book_id = b.id AND v.kind = 'ebook' AND v.is_active = 1 WHERE b.is_active = 1 AND ${where} ORDER BY b.sort DESC, b.id;`,
  );
  if (a.books !== "all") {
    const missing = a.books.filter((id) => !rows.some((r) => r.id === id));
    if (missing.length) fail(`本が見つかりません: ${missing.join(", ")}`);
  }
  const bad = rows.filter((r) => !r.variant_id || !r.pdf_key);
  if (bad.length) fail(`電子版の品目か PDF がありません: ${bad.map((r) => r.id).join(", ")}`);
  if (rows.length === 0) fail("渡せる本がありません");
  const ev = d1<{ id: string; name: string; ticket_until: string | null }>(a.mode, `SELECT id, name, ticket_until FROM events WHERE id = ${q(a.event)};`);
  if (ev.length === 0) fail(`イベントが見つかりません: ${a.event}`);

  // 期限: --days / --until が無ければ、イベントの券の期限(日本時間のその日の終わり)。それも無ければ 365 日(Worker の POS と同じ決め方)
  const now = Math.floor(Date.now() / 1000);
  const exp = a.expArg ?? (ev[0]!.ticket_until ? endOfDayJst(ev[0]!.ticket_until) : now + 365 * 86400);
  if (exp <= now) fail(`イベント ${a.event} の券の期限(${ev[0]!.ticket_until})を過ぎています。--until か --days で指定するか、管理画面で期限を直してください`);

  // 行を作る。価格 0 の「その他」の購入として記録し、券を 1 枚付ける
  const purchaseId = newId();
  const token = newId();
  const createdBy = `cli:${userInfo().username}`;
  const sql = [
    `INSERT INTO purchases (id, event_id, payment_method, total_jpy, note, created_by, created_at) VALUES (${q(purchaseId)}, ${q(a.event)}, 'other', 0, ${q(a.note)}, ${q(createdBy)}, ${now});`,
    `INSERT INTO purchase_items (purchase_id, variant_id, quantity, unit_price_jpy) VALUES ${rows.map((r) => `(${q(purchaseId)}, ${q(r.variant_id!)}, 1, 0)`).join(", ")};`,
    `INSERT INTO tokens (id, purchase_id, exp, key_id, max_downloads_per_book, created_at) VALUES (${q(token)}, ${q(purchaseId)}, ${exp}, ${Number(keyId)}, ${a.max}, ${now});`,
  ].join("\n");

  const sig = sign(key, token, exp);
  const url = `${a.baseUrl}/d/${token}?exp=${exp}&k=${keyId}&sig=${sig}&b=${rows.map((r) => r.id).join(",")}`;
  const code = `${token.slice(0, 5)}-${token.slice(5)}`;
  const expLabel = new Date(exp * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

  if (a.dryRun) {
    console.log("--- dry-run: D1 には書きません ---");
    console.log(sql);
    console.log(`URL: ${url}`);
    return;
  }
  d1(a.mode, sql);

  mkdirSync(a.out, { recursive: true });
  const base = join(a.out, token);
  await QRCode.toFile(`${base}.png`, url, { errorCorrectionLevel: "M", width: 640, margin: 2 });
  writeFileSync(`${base}.svg`, await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2 }));
  writeFileSync(
    `${base}.txt`,
    [
      `発行: ${new Date(now * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}(${a.mode})`,
      `購入 ID: ${purchaseId}`,
      `券 ID(ダウンロードコード): ${code}`,
      `期限: ${expLabel}`,
      `回数: ${a.max === 0 ? "無制限" : `本ごと ${a.max} 回`}`,
      `本: ${rows.map((r) => `${r.id}(${r.title})`).join(", ")}`,
      `URL: ${url}`,
      "",
    ].join("\n"),
  );

  // 印刷用(scripts/print-tickets.ts)が読む構造化データ
  writeFileSync(
    `${base}.json`,
    JSON.stringify(
      { token, code, purchase_id: purchaseId, url, exp, max: a.max, mode: a.mode, issued_at: now, books: rows.map((r) => ({ id: r.id, title: r.title })) },
      null,
      2,
    ),
  );

  console.log(await QRCode.toString(url, { type: "terminal", small: true }));
  console.log(`発行しました(${a.mode === "remote" ? "本番" : "ローカル"})`);
  console.log(`  購入 ID: ${purchaseId}  取り消し: ${a.baseUrl}/admin/purchases/${purchaseId}`);
  console.log(`  ダウンロードコード: ${code}`);
  console.log(`  期限: ${expLabel}  回数: ${a.max === 0 ? "無制限" : `本ごと ${a.max} 回`}`);
  console.log(`  本: ${rows.map((r) => r.title).join(" / ")}`);
  console.log(`  URL: ${url}`);
  console.log(`  QR: ${base}.png(${base}.svg、${base}.txt、${base}.json)`);
}

main().catch((e) => fail(String(e)));
