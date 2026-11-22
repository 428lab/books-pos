#!/usr/bin/env node
/**
 * 旧サイト(428lab/books, Astro)の書籍データを data/books.yaml に取り込む。
 *
 *   node scripts/import-astro.ts <Astro リポジトリのパス>
 *
 * - src/content/book/00N.json → 対応する本の detail(長い紹介文・出展スペース・目次・書いた人・リンク・正誤表・サンプル枚数)
 * - market(技術書典マーケット / BOOTH)→ market_url / booth_url。短い紹介文 → description。どれも未設定のときだけ入れる
 * - public/images/book/00N/{1..n}.webp → inbox/samples/<本の id>/<n>.webp(R2 へは scripts/upload-pdfs.sh samples)
 * 価格は取り込まない(books.yaml の prices が正)。何度流しても同じ結果になる。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMap, isSeq, parseDocument } from "yaml";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** 旧サイトの連番 → この基盤の本の id */
const MAP: Record<string, string> = { "001": "tbf14", "002": "tbf15", "003": "tbf16", "004": "tbf17", "005": "tbf18" };

type AstroBook = {
  id: string;
  title: string;
  description?: string;
  longDescription?: string;
  events?: { eventName: string; spaceNo: string }[];
  market?: { name: string; url: string }[];
  samplePage?: number;
  index?: { section: string; contents: string[] }[];
  member?: { role: string; member: { name: string; url1?: string; url2?: string; url3?: string; label1?: string; label2?: string; label3?: string }[] }[];
  link?: { name: string; url: string; page: number }[];
  errata?: { target: string; error: string; correct: string }[];
};

type Detail = {
  long_description?: string;
  spaces?: { event: string; space: string }[];
  toc?: { section: string; items: string[] }[];
  members?: { role: string; people: { name: string; links: { label: string; url: string }[] }[] }[];
  links?: { page: number | null; name: string; url: string }[];
  errata?: { target: string; error: string; correct: string }[];
  samples?: number;
};

function fail(msg: string): never {
  console.error(`import-astro: ${msg}`);
  process.exit(1);
}

/** <br> を改行にし、ほかのタグは落とす */
function brToLines(s?: string): string | undefined {
  if (!s) return undefined;
  const t = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((x) => x.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t || undefined;
}

const isHttp = (u?: string): u is string => !!u && /^https?:\/\/\S+$/.test(u);

function toDetail(b: AstroBook): Detail {
  const d: Detail = {};
  const ld = brToLines(b.longDescription);
  if (ld) d.long_description = ld;
  if (b.events?.length) d.spaces = b.events.map((e) => ({ event: e.eventName, space: e.spaceNo }));
  if (b.index?.length) d.toc = b.index.map((i) => ({ section: i.section, items: i.contents }));
  if (b.member?.length) {
    d.members = b.member.map((m) => ({
      role: m.role,
      people: m.member.map((p) => ({
        name: p.name,
        links: (
          [
            [p.label1, p.url1],
            [p.label2, p.url2],
            [p.label3, p.url3],
          ] as [string | undefined, string | undefined][]
        )
          .filter(([, u]) => isHttp(u))
          .map(([l, u]) => ({ label: l || u!, url: u! })),
      })),
    }));
  }
  if (b.link?.length) d.links = b.link.map((l) => ({ page: Number.isInteger(l.page) ? l.page : null, name: l.name, url: l.url }));
  if (b.errata?.length) d.errata = b.errata.map((e) => ({ target: e.target, error: e.error, correct: e.correct }));
  if (b.samplePage && b.samplePage > 0) d.samples = b.samplePage;
  return d;
}

function main(): void {
  const src = process.argv[2];
  if (!src) fail("Astro リポジトリのパスを渡してください");
  const contentDir = join(src, "src/content/book");
  if (!existsSync(contentDir)) fail(`${contentDir} がありません`);

  const yamlPath = join(ROOT, "data/books.yaml");
  const doc = parseDocument(readFileSync(yamlPath, "utf8"));
  const books = doc.get("books");
  if (!isSeq(books)) fail("books.yaml の books が配列ではありません");

  let updated = 0;
  let copied = 0;
  for (const file of readdirSync(contentDir).filter((f) => f.endsWith(".json")).sort()) {
    const astro = JSON.parse(readFileSync(join(contentDir, file), "utf8")) as AstroBook;
    const targetId = MAP[astro.id];
    if (!targetId) {
      console.error(`import-astro: ${file}(${astro.title})は対応表にないので飛ばします`);
      continue;
    }
    const item = books.items.find((it) => isMap(it) && it.get("id") === targetId);
    if (!item || !isMap(item)) fail(`books.yaml に ${targetId} がありません`);

    item.set("detail", doc.createNode(toDetail(astro)));
    const market = astro.market?.find((m) => /技術書典/.test(m.name) && isHttp(m.url))?.url;
    const booth = astro.market?.find((m) => /booth/i.test(m.name) && isHttp(m.url))?.url;
    if (market && !item.get("market_url")) item.set("market_url", market);
    if (booth && !item.get("booth_url")) item.set("booth_url", booth);
    const desc = brToLines(astro.description);
    if (desc && !item.get("description")) item.set("description", desc);
    updated++;

    // 紙面サンプルを inbox/samples/<id>/ に集める(inbox/ はコミットしない)
    const n = astro.samplePage ?? 0;
    for (let i = 1; i <= n; i++) {
      const from = join(src, "public/images/book", astro.id, `${i}.webp`);
      if (!existsSync(from)) {
        console.error(`import-astro: ${from} がありません`);
        continue;
      }
      const dir = join(ROOT, "inbox/samples", targetId);
      mkdirSync(dir, { recursive: true });
      copyFileSync(from, join(dir, `${i}.webp`));
      copied++;
    }
  }
  writeFileSync(yamlPath, doc.toString({ lineWidth: 0 }));
  console.error(`import-astro: ${updated} 冊を更新し、サンプル画像を ${copied} 枚 inbox/samples/ に置きました。次は node scripts/seed.ts --write`);
}

main();
