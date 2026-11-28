#!/usr/bin/env node
/**
 * data/books.yaml → D1 の初期データ(upsert の SQL)。
 *
 *   node scripts/seed.ts                 # SQL を標準出力に出す
 *   node scripts/seed.ts --write         # scripts/seed.sql に書く
 *   node scripts/seed.ts --apply --local # ローカル D1 に流す(--remote で本番。wrangler whoami を確認してから)
 *
 * Node 22.18 以降は TypeScript をそのまま実行できる(型の記法だけ使い、enum などは使わない)。
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

type Kind = "paper" | "ebook" | "set";
// 売る種類は set(紙+電子)と ebook(電子)。paper は過去の記録のために受け付けるだけ
const KINDS: readonly Kind[] = ["set", "ebook", "paper"];

type EventYaml = {
  id: string;
  name: string;
  starts_on?: string | null;
  ends_on?: string | null;
  /** このイベントだけの価格の初期値。{本の ID: {種類: 円}}。管理画面(/admin/events)で直した値は上書きしない */
  prices?: Record<string, Partial<Record<Kind, number>>>;
};
type BookYaml = {
  id: string;
  slug?: string;
  title: string;
  subtitle?: string | null;
  event_label?: string | null;
  event_no?: number | null;
  published_on?: string | null;
  cover?: string | null;
  pdf?: string | null;
  description?: string | null;
  market_url?: string | null;
  booth_url?: string | null;
  /** 書籍詳細(長い紹介文・目次・書いた人など)。形は src/lib/catalog.ts の BookDetail。そのまま JSON で保存する */
  detail?: Record<string, unknown> | null;
  prices?: Partial<Record<Kind, number | null>>;
  active?: boolean;
  sort?: number;
};
type Data = { events: EventYaml[]; books: BookYaml[] };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DB_NAME = "books-db";

function fail(msg: string): never {
  console.error(`seed: ${msg}`);
  process.exit(1);
}

function q(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : fail(`整数ではありません: ${v}`);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replace(/'/g, "''")}'`;
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validate(data: Data): void {
  if (!Array.isArray(data.events) || data.events.length === 0) fail("events がありません");
  if (!Array.isArray(data.books) || data.books.length === 0) fail("books がありません");
  const seen = new Set<string>();
  for (const e of data.events) {
    if (!ID_RE.test(e.id)) fail(`イベント ID が不正: ${e.id}`);
    if (seen.has(e.id)) fail(`イベント ID が重複: ${e.id}`);
    seen.add(e.id);
    if (!e.name) fail(`イベント ${e.id} に name がありません`);
    for (const d of [e.starts_on, e.ends_on]) if (d && !DATE_RE.test(String(d))) fail(`イベント ${e.id} の日付が YYYY-MM-DD ではありません: ${d}`);
  }
  const bookIds = new Set<string>();
  const slugs = new Set<string>();
  for (const b of data.books) {
    if (!ID_RE.test(b.id)) fail(`本の ID が不正: ${b.id}`);
    if (bookIds.has(b.id)) fail(`本の ID が重複: ${b.id}`);
    bookIds.add(b.id);
    const slug = b.slug ?? b.id;
    if (!ID_RE.test(slug)) fail(`本 ${b.id} の slug が不正: ${slug}`);
    if (slugs.has(slug)) fail(`slug が重複: ${slug}`);
    slugs.add(slug);
    if (!b.title) fail(`本 ${b.id} に title がありません`);
    if (b.published_on && !DATE_RE.test(String(b.published_on))) fail(`本 ${b.id} の published_on が YYYY-MM-DD ではありません`);
    if (b.cover && !/^covers\/[A-Za-z0-9._-]+$/.test(b.cover)) fail(`本 ${b.id} の cover は covers/ 配下にしてください`);
    if (b.pdf && !/^pdf\/[A-Za-z0-9._-]+\.pdf$/.test(b.pdf)) fail(`本 ${b.id} の pdf は pdf/ 配下の .pdf にしてください`);
    if (b.detail !== undefined && b.detail !== null) {
      if (typeof b.detail !== "object" || Array.isArray(b.detail)) fail(`本 ${b.id} の detail はマップにしてください`);
      const s = b.detail.samples;
      if (s !== undefined && (!Number.isInteger(s) || (s as number) < 0 || (s as number) > 30)) fail(`本 ${b.id} の detail.samples は 0〜30 の整数にしてください`);
      for (const k of ["spaces", "toc", "members", "links", "errata"]) {
        if (b.detail[k] !== undefined && !Array.isArray(b.detail[k])) fail(`本 ${b.id} の detail.${k} は配列にしてください`);
      }
    }
    for (const [kind, price] of Object.entries(b.prices ?? {})) {
      if (!KINDS.includes(kind as Kind)) fail(`本 ${b.id} の価格の種類が不正: ${kind}`);
      if (price !== null && (!Number.isInteger(price) || (price as number) < 0)) fail(`本 ${b.id} の ${kind} の価格が不正: ${price}`);
    }
  }
  const books = new Map(data.books.map((b) => [b.id, b]));
  for (const e of data.events) {
    for (const [bookId, prices] of Object.entries(e.prices ?? {})) {
      const b = books.get(bookId);
      if (!b) fail(`イベント ${e.id} の prices に知らない本があります: ${bookId}`);
      const last = e.ends_on ?? e.starts_on;
      if (b.published_on && last && String(b.published_on) > String(last)) fail(`イベント ${e.id} の時点では本 ${bookId} はまだ出ていません(価格を書けません)`);
      for (const [kind, price] of Object.entries(prices ?? {})) {
        if (!(kind in (b.prices ?? {}))) fail(`イベント ${e.id} の ${bookId} に、品目の無い種類があります: ${kind}`);
        if (!Number.isInteger(price) || (price as number) < 0) fail(`イベント ${e.id} の ${bookId} ${kind} の価格が不正: ${price}`);
      }
    }
  }
}

function toSql(data: Data): string {
  const out: string[] = [
    "-- このファイルは scripts/seed.ts が data/books.yaml から生成する。直接編集せず、YAML を直して `node scripts/seed.ts --write`。",
    "-- 何度流しても同じ結果になる(ON CONFLICT で上書き)。イベントごとの価格だけは初期値で、既にある行は触らない。",
    "",
    "INSERT INTO events (id, name, starts_on, ends_on) VALUES",
    data.events.map((e) => `  (${q(e.id)}, ${q(e.name)}, ${q(e.starts_on ?? null)}, ${q(e.ends_on ?? null)})`).join(",\n"),
    "ON CONFLICT(id) DO UPDATE SET name = excluded.name, starts_on = excluded.starts_on, ends_on = excluded.ends_on;",
    "",
    "INSERT INTO books (id, slug, title, subtitle, event_label, event_no, published_on, cover_key, pdf_key, description, market_url, booth_url, detail_json, is_active, sort) VALUES",
    data.books
      .map(
        (b) =>
          `  (${[
            q(b.id), q(b.slug ?? b.id), q(b.title), q(b.subtitle ?? null), q(b.event_label ?? null), q(b.event_no ?? null),
            q(b.published_on ? String(b.published_on) : null), q(b.cover ?? null), q(b.pdf ?? null), q(b.description ?? null),
            q(b.market_url ?? null), q(b.booth_url ?? null), q(b.detail ? JSON.stringify(b.detail) : null), q(b.active ?? true), q(b.sort ?? 0),
          ].join(", ")})`,
      )
      .join(",\n"),
    "ON CONFLICT(id) DO UPDATE SET",
    "  slug = excluded.slug, title = excluded.title, subtitle = excluded.subtitle, event_label = excluded.event_label,",
    "  event_no = excluded.event_no, published_on = excluded.published_on, cover_key = excluded.cover_key, pdf_key = excluded.pdf_key,",
    "  description = excluded.description, market_url = excluded.market_url, booth_url = excluded.booth_url, detail_json = excluded.detail_json,",
    "  is_active = excluded.is_active, sort = excluded.sort;",
    "",
  ];
  const variants: string[] = [];
  for (const b of data.books) {
    for (const kind of KINDS) {
      const prices = b.prices ?? {};
      if (!(kind in prices)) continue;
      variants.push(`  (${q(`${b.id}-${kind}`)}, ${q(b.id)}, ${q(kind)}, ${q(prices[kind] ?? null)}, 1)`);
    }
  }
  out.push(
    "INSERT INTO variants (id, book_id, kind, price_jpy, is_active) VALUES",
    variants.join(",\n"),
    "ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, kind = excluded.kind, price_jpy = excluded.price_jpy, is_active = excluded.is_active;",
    "",
    "-- prices に無い種類の品目は無効化する(紙のみの廃止など)。購入記録が参照するので行は消さない",
  );
  for (const b of data.books) {
    const kinds = KINDS.filter((k) => k in (b.prices ?? {}));
    out.push(`UPDATE variants SET is_active = 0 WHERE book_id = ${q(b.id)}${kinds.length ? ` AND kind NOT IN (${kinds.map(q).join(", ")})` : ""};`);
  }
  out.push("");
  const eventPrices: string[] = [];
  for (const e of data.events) {
    for (const [bookId, prices] of Object.entries(e.prices ?? {})) {
      for (const kind of KINDS) if (prices[kind] !== undefined) eventPrices.push(`  (${q(e.id)}, ${q(`${bookId}-${kind}`)}, ${q(prices[kind])})`);
    }
  }
  if (eventPrices.length) {
    out.push(
      "-- イベントごとの価格の初期値。管理画面(/admin/events)で直せるので、既にある行は上書きしない",
      "INSERT INTO event_prices (event_id, variant_id, price_jpy) VALUES",
      eventPrices.join(",\n"),
      "ON CONFLICT(event_id, variant_id) DO NOTHING;",
      "",
    );
  }
  return out.join("\n");
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  const data = parse(readFileSync(join(ROOT, "data/books.yaml"), "utf8")) as Data;
  validate(data);
  const sql = toSql(data);

  if (args.has("--write")) {
    writeFileSync(join(ROOT, "scripts/seed.sql"), sql);
    console.error(`seed: scripts/seed.sql を書きました(本 ${data.books.length} 冊、イベント ${data.events.length} 件)`);
  }
  if (args.has("--apply")) {
    const mode = args.has("--remote") ? "--remote" : "--local";
    if (mode === "--remote" && !args.has("--yes")) fail("--remote は本番の D1 を書き換えます。wrangler whoami で確認し、--yes を付けて実行してください");
    const dir = mkdtempSync(join(tmpdir(), "books-seed-"));
    const file = join(dir, "seed.sql");
    writeFileSync(file, sql);
    try {
      const r = spawnSync("npx", ["wrangler", "d1", "execute", DB_NAME, mode, "--file", file], { cwd: ROOT, stdio: "inherit" });
      if (r.status !== 0) fail(`wrangler d1 execute が失敗しました(${r.status})`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  if (!args.has("--write") && !args.has("--apply")) process.stdout.write(sql);
}

main();
