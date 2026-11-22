/**
 * 公開カタログ(books.428lab.net)が使うデータ。
 * トップ(新作・既刊一覧)、書籍詳細、購入者ページの表示はすべてここから取る。
 */

/** books.detail_json の形。data/books.yaml の detail がそのまま入る。どの項目も省略できる */
export type BookDetail = {
  /** 長い紹介文。段落は改行(\n)で区切る */
  long_description?: string;
  /** 出展したイベントとスペース番号(例: 技術書典18 / し03) */
  spaces?: { event: string; space: string }[];
  /** 目次。章ごとに節の一覧 */
  toc?: { section: string; items: string[] }[];
  /** 書いた人たち。役割ごとに人と、その人のリンク */
  members?: { role: string; people: { name: string; links: { label: string; url: string }[] }[] }[];
  /** 本誌内で紹介したサイト */
  links?: { page: number | null; name: string; url: string }[];
  /** 正誤表 */
  errata?: { target: string; error: string; correct: string }[];
  /** 紙面サンプルの枚数。画像は /samples/<本の id>/<1..n>.webp */
  samples?: number;
};

export type Prices = { paper: number | null; ebook: number | null; set: number | null };

export type CatalogBook = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  event_label: string | null;
  event_no: number | null;
  published_on: string | null;
  cover_key: string | null;
  description: string | null;
  market_url: string | null;
  booth_url: string | null;
  /** null は価格未定。0 は無償配布。種類ごとに扱っていなければ null */
  prices: Prices;
  /** いちばん新しい回(event_no が最大)の本 */
  is_new: boolean;
  /** 値段のある種類がすべて 0 円(無償配布物) */
  is_free: boolean;
  detail: BookDetail;
  /** 紙面サンプル画像の URL(/samples/...)。無ければ空 */
  sample_urls: string[];
};

type BookRow = {
  id: string; slug: string; title: string; subtitle: string | null; event_label: string | null; event_no: number | null;
  published_on: string | null; cover_key: string | null; description: string | null; market_url: string | null; booth_url: string | null;
  detail_json: string | null;
};
type VariantRow = { book_id: string; kind: "paper" | "ebook" | "set"; price_jpy: number | null };

const SELECT_BOOKS =
  "SELECT id, slug, title, subtitle, event_label, event_no, published_on, cover_key, description, market_url, booth_url, detail_json FROM books WHERE is_active = 1 ORDER BY sort DESC, id";

export function parseDetail(json: string | null): BookDetail {
  if (!json) return {};
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as BookDetail) : {};
  } catch {
    return {};
  }
}

export function sampleUrls(bookId: string, n: number | undefined): string[] {
  const count = Math.max(0, Math.min(Math.floor(Number(n) || 0), 30));
  return Array.from({ length: count }, (_, i) => `/samples/${bookId}/${i + 1}.webp`);
}

/** 公開中の本をすべて返す(sort の降順)。件数は十数冊なので毎回まとめて取る */
export async function loadCatalog(db: D1Database): Promise<CatalogBook[]> {
  const [books, variants] = await Promise.all([
    db.prepare(SELECT_BOOKS).all<BookRow>(),
    db.prepare("SELECT book_id, kind, price_jpy FROM variants WHERE is_active = 1").all<VariantRow>(),
  ]);
  const prices = new Map<string, Prices>();
  for (const v of variants.results) {
    const p = prices.get(v.book_id) ?? { paper: null, ebook: null, set: null };
    p[v.kind] = v.price_jpy;
    prices.set(v.book_id, p);
  }
  const latest = Math.max(0, ...books.results.map((b) => b.event_no ?? 0));
  return books.results.map((b) => {
    const p = prices.get(b.id) ?? { paper: null, ebook: null, set: null };
    const defined = Object.values(p).filter((x): x is number => x !== null);
    const detail = parseDetail(b.detail_json);
    const { detail_json: _omit, ...rest } = b;
    return {
      ...rest,
      prices: p,
      is_new: latest > 0 && b.event_no === latest,
      is_free: defined.length > 0 && defined.every((x) => x === 0),
      detail,
      sample_urls: sampleUrls(b.id, detail.samples),
    };
  });
}

/** id か slug で 1 冊。見つからなければ null */
export function findBook(books: CatalogBook[], idOrSlug: string): CatalogBook | null {
  return books.find((b) => b.id === idOrSlug || b.slug === idOrSlug) ?? null;
}
