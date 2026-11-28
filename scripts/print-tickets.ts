#!/usr/bin/env node
/**
 * 発行済みの券を A4 に 8 枚(2 列 × 4 行)並べた印刷用 PDF を作る。札には表紙・QR・URL・ダウンロードコード・期限を載せる。
 *
 *   node scripts/print-tickets.ts --tickets ab12cd34ef --copies 8
 *   node scripts/print-tickets.ts --tickets a,b,c,d,e,f,g,h
 *   node scripts/print-tickets.ts --tickets ab12cd34ef --copies 16 --out tickets/print.pdf
 *
 * オプション
 *   --tickets ID,ID,...   券 ID(scripts/issue-ticket.ts が tickets/ に出した .json か .txt を読む)
 *   --copies N            各券を何枚ずつ札にするか(既定 1)。8 の倍数にすると紙がきれいに埋まる
 *   --out FILE            出力する PDF(既定 tickets/print-<日時>.pdf)。同じ名前で .html も残す(手直し用)
 *   --covers DIR          表紙の置き場(既定 inbox/covers。<本の id>.png|jpg|jpeg|webp。無ければ書名の札)
 *   --note TEXT           札の下に出す一言(既定「QR を読むか、トップページの「ダウンロードコードをお持ちの方」にコードを入れてください」)
 *
 * PDF 化はヘッドレスの Google Chrome(--print-to-pdf)。用紙は A4 縦、余白 8mm、札は 94mm × 68mm、点線で切り取り線。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PER_PAGE = 8;

function fail(msg: string): never {
  console.error(`print-tickets: ${msg}`);
  process.exit(1);
}

type Ticket = { token: string; code: string; url: string; exp: number; max: number; books: { id: string; title: string }[] };

/** issue-ticket.ts の .json を読む。無ければ .txt(人向けのメモ)から拾う */
function loadTicket(dir: string, id: string): Ticket {
  if (!/^[a-z0-9]{10}$/.test(id)) fail(`券 ID が不正です: ${id}`);
  const json = join(dir, `${id}.json`);
  if (existsSync(json)) {
    const t = JSON.parse(readFileSync(json, "utf8")) as Ticket;
    return { token: t.token, code: t.code, url: t.url, exp: t.exp, max: t.max, books: t.books };
  }
  const txt = join(dir, `${id}.txt`);
  if (!existsSync(txt)) fail(`${json} も ${txt} もありません`);
  const text = readFileSync(txt, "utf8");
  const url = /^URL: (\S+)/m.exec(text)?.[1];
  const code = /^券 ID\(ダウンロードコード\): (\S+)/m.exec(text)?.[1];
  const booksLine = /^本: (.+)$/m.exec(text)?.[1] ?? "";
  if (!url || !code) fail(`${txt} から URL かコードが読めません`);
  const exp = Number(new URL(url).searchParams.get("exp"));
  const max = /^回数: 無制限/m.test(text) ? 0 : Number(/^回数: 本ごと (\d+) 回/m.exec(text)?.[1] ?? 5);
  const books = [...booksLine.matchAll(/([a-z0-9-]+)\(([^)]*)\)/g)].map((m) => ({ id: m[1]!, title: m[2]! }));
  return { token: id, code, url, exp, max, books };
}

function coverPath(dir: string, bookId: string): string | null {
  for (const ext of ["png", "jpg", "jpeg", "webp"]) {
    const p = join(dir, `${bookId}.${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function expLabel(exp: number): string {
  return new Date(exp * 1000).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" });
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const get = (n: string) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : undefined);
  const ids = (get("--tickets") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0) fail("--tickets ID,ID,... を指定してください");
  const copies = get("--copies") === undefined ? 1 : Number(get("--copies"));
  if (!Number.isInteger(copies) || copies < 1 || copies > 400) fail("--copies は 1〜400 の整数にしてください");
  const ticketsDir = join(ROOT, "tickets");
  const coversDir = resolve(ROOT, get("--covers") ?? "inbox/covers");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-");
  const out = resolve(ROOT, get("--out") ?? join("tickets", `print-${stamp}.pdf`));
  const note = get("--note") ?? "QR を読むか、トップページの「ダウンロードコードをお持ちの方」にコードを入れてください";
  if (!existsSync(CHROME)) fail(`Google Chrome が見つかりません: ${CHROME}`);

  const tickets = ids.map((id) => loadTicket(ticketsDir, id));
  const cards: Ticket[] = [];
  for (const t of tickets) for (let i = 0; i < copies; i++) cards.push(t);

  // 札の HTML
  const cardHtml = await Promise.all(
    cards.map(async (t) => {
      const qr = await QRCode.toString(t.url, { type: "svg", errorCorrectionLevel: "M", margin: 0 });
      const shown = t.books.slice(0, 2); // 札の高さに収まるのは大 1 + 小 1 まで。残りは「+N」
      const covers = shown
        .map((b) => {
          const p = coverPath(coversDir, b.id);
          return p
            ? `<img class="cover" src="file://${p}" alt="${esc(b.title)}">`
            : `<div class="cover cover--text"><span>${esc(b.title)}</span></div>`;
        })
        .join("");
      const rest = t.books.length - shown.length;
      const titles = t.books.length === 1 ? esc(t.books[0]!.title) : `${esc(t.books[0]!.title)} ほか ${t.books.length - 1} 冊`;
      const host = new URL(t.url).host;
      return `<section class="card">
  <div class="covers">${covers}${rest > 0 ? `<div class="more">+${rest}</div>` : ""}</div>
  <div class="body">
    <p class="brand">四谷ラボ BOOKS ─ 電子版ダウンロード券</p>
    <p class="titles">${titles}</p>
    <div class="row">
      <div class="qr">${qr}</div>
      <div class="meta">
        <p class="label">ダウンロードコード</p>
        <p class="code">${esc(t.code)}</p>
        <p class="label">入力先</p>
        <p class="host">${esc(host)}</p>
        <p class="label">期限</p>
        <p class="exp">${esc(expLabel(t.exp))} まで${t.max === 0 ? "・回数制限なし" : `・本ごと ${t.max} 回`}</p>
      </div>
    </div>
    <p class="url">${esc(t.url)}</p>
    <p class="note">${esc(note)}</p>
  </div>
</section>`;
    }),
  );
  // 8 枚ずつページに分ける(最後のページは空の札で埋める)
  const pages: string[] = [];
  for (let i = 0; i < cardHtml.length; i += PER_PAGE) {
    const chunk = cardHtml.slice(i, i + PER_PAGE);
    while (chunk.length < PER_PAGE) chunk.push('<section class="card card--empty"></section>');
    pages.push(`<div class="page">${chunk.join("\n")}</div>`);
  }

  const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>ダウンロード券(${cards.length} 枚)</title>
<style>
@page { size: A4 portrait; margin: 8mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: "Hiragino Sans", "Noto Sans JP", "Helvetica Neue", Arial, sans-serif; color: #1d1d1b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 194mm; height: 281mm; display: grid; grid-template-columns: repeat(2, 94mm); grid-template-rows: repeat(4, 68mm); gap: 3mm 6mm; page-break-after: always; align-content: start; }
.page:last-child { page-break-after: auto; }
.card { width: 94mm; height: 68mm; border: 0.3mm dashed #9a9a94; border-radius: 2mm; padding: 3mm; display: flex; gap: 3mm; overflow: hidden; background: #fff; }
.card--empty { border-color: transparent; }
.covers { width: 22mm; flex: none; display: flex; flex-direction: column; gap: 1.5mm; align-items: center; }
.cover { width: 22mm; height: 31mm; object-fit: cover; border: 0.2mm solid #ddd; border-radius: 1mm; background: #f3f1ec; }
.covers .cover:nth-child(n+2) { width: 14mm; height: 20mm; }
.cover--text { display: flex; align-items: center; justify-content: center; padding: 1.5mm; text-align: center; font-size: 6pt; line-height: 1.3; font-weight: 700; color: #3d3935; }
.more { font-size: 7pt; color: #6b6b66; font-weight: 700; }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
p { margin: 0; }
.brand { font-size: 6.5pt; letter-spacing: 0.08em; color: #D80011; font-weight: 700; }
.titles { font-size: 8pt; font-weight: 700; line-height: 1.25; margin-top: 0.5mm; height: 7mm; overflow: hidden; }
.row { display: flex; gap: 2.5mm; margin-top: 1.5mm; align-items: flex-start; }
.qr { width: 28mm; height: 28mm; flex: none; }
.qr svg { width: 28mm; height: 28mm; display: block; }
.meta { flex: 1; min-width: 0; }
.label { font-size: 5.5pt; color: #6b6b66; margin-top: 1mm; }
.label:first-child { margin-top: 0; }
.code { font-family: Menlo, "SF Mono", monospace; font-size: 11.5pt; font-weight: 700; letter-spacing: 0.04em; line-height: 1.1; white-space: nowrap; }
.host { font-family: Menlo, "SF Mono", monospace; font-size: 6pt; word-break: break-all; }
.exp { font-size: 7pt; font-weight: 700; }
.url { font-family: Menlo, "SF Mono", monospace; font-size: 5pt; line-height: 1.25; color: #444; word-break: break-all; margin-top: auto; }
.note { font-size: 5.5pt; color: #6b6b66; margin-top: 0.8mm; line-height: 1.25; }
</style></head><body>${pages.join("\n")}</body></html>`;

  mkdirSync(dirname(out), { recursive: true });
  const htmlPath = out.replace(/\.pdf$/i, "") + ".html";
  writeFileSync(htmlPath, html);
  const r = spawnSync(
    CHROME,
    ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=5000", `--print-to-pdf=${out}`, `file://${htmlPath}`],
    { encoding: "utf8" },
  );
  if (r.status !== 0 || !existsSync(out)) fail(`Chrome で PDF にできませんでした\n${(r.stderr || "").slice(-600)}`);
  console.log(`PDF: ${out}`);
  console.log(`  ${cards.length} 枚の札、${pages.length} ページ(A4、1 ページ 8 枚)。手直し用の HTML: ${htmlPath}`);
  for (const t of tickets) console.log(`  ${t.code}  ${t.books.length} 冊  ${expLabel(t.exp)} まで  ×${copies}`);
}

main().catch((e) => fail(String(e)));
