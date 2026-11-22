/**
 * 公開面のトップで使う、本のマスタ以外のデータ(メインビジュアル、お知らせ)。
 * 旧サイトと同じく data/site.json を手で書き、デプロイで反映する。
 */
import raw from "../../data/site.json";

export type MvItem = { pc: string; sp: string; href: string };
export type NewsItem = { date: string; body: string; href: string | null };
export type SiteData = { mv: MvItem[]; news: NewsItem[] };

const data = raw as { mv?: MvItem[]; news?: NewsItem[] };
export const SITE: SiteData = { mv: data.mv ?? [], news: data.news ?? [] };
