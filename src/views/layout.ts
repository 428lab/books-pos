import { html, raw } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";
import { assetUrl } from "../routes/assets";

export type Html = HtmlEscapedString | Promise<HtmlEscapedString>;

export function yen(n: number): string {
  return `¥${n.toLocaleString("ja-JP")}`;
}

/** unix 秒を日本時間の日付にする(例: 2027年11月22日) */
export function dateJa(sec: number): string {
  return new Date(sec * 1000).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" });
}

export function dateTimeJa(sec: number): string {
  return new Date(sec * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function coverUrl(coverKey: string | null): string | null {
  if (!coverKey) return null;
  return `/${coverKey.replace(/^\/+/, "")}`;
}

/**
 * 管理画面の共通の CSS(業務系のトーン。ライト固定)。
 * 白いパネル + 薄いグレーの罫線 + プライマリの青 1 色 + 危険の赤 + 完了の緑。角丸は 4〜6px、影はほぼ無し。
 * 寸法は「スマホ(標準): 入力 16px・押す物 44px」「PC(幅 900px 以上かつマウス): 文字 14px・入力 34px」の 2 段。
 * 公開面は siteLayout(旧サイトの SCSS)を使い、これは読まない。
 */
const BASE_CSS = `
:root{
  --bg:#f4f5f7;--panel:#fff;--fg:#1f2328;--muted:#5c636e;--line:#d8dce2;--line-soft:#e9ecf0;--soft:#f3f4f6;--hover:#f8f9fb;
  --primary:#1d5ea8;--primary-fg:#fff;--primary-soft:#e9f1fb;--primary-line:#9dbde3;
  --danger:#c42b2b;--danger-soft:#fdeeee;--ok:#2b7a3b;--ok-soft:#e8f4ea;--warn:#a85d00;--warn-soft:#fff5e5;
  /* 以前の名前(各ページの CSS が参照している) */
  --card:var(--panel);--accent:var(--primary);--accent-fg:var(--primary-fg);--link:var(--primary);--focus:var(--primary);
  --radius:6px;--btn-radius:4px;
  --ctl-h:44px;--ctl-fs:16px;--fs:15px;
  --font:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif;
  --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  --adm-max:1200px;--gut:16px;
  color-scheme:light;
}
@media (min-width:900px){:root{--gut:24px}}
@media (min-width:900px) and (hover:hover) and (pointer:fine){:root{--ctl-h:34px;--ctl-fs:14px;--fs:14px}}
*{box-sizing:border-box}
[hidden]{display:none !important}
html{-webkit-text-size-adjust:100%;scroll-padding-top:110px}
body{margin:0;background:var(--bg);color:var(--fg);font:var(--fs)/1.6 var(--font);-webkit-font-smoothing:antialiased}
h1{font-size:20px;line-height:1.35;margin:0;font-weight:700}
h2{font-size:14px;line-height:1.4;margin:0;font-weight:700}
h3{font-size:14px;line-height:1.4;margin:0}
p{margin:0}
a{color:var(--link);text-underline-offset:.18em}
:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.muted{color:var(--muted)}
.small{font-size:13px}
.num,.tnum{font-variant-numeric:tabular-nums}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.row{display:flex;gap:12px;align-items:flex-start}
.stack{display:grid;gap:12px}
/* 管理画面の外(ログインが要る旨のページなど)で使う細い 1 列 */
.wrap{max-width:560px;margin:0 auto;padding:16px}
.card,.panel{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius)}
.card{padding:14px}

/* ---------- ボタンと入力欄 ---------- */
button,.btn{font:inherit;font-size:var(--ctl-fs);font-weight:600;line-height:1.25;min-height:var(--ctl-h);border-radius:var(--btn-radius);border:1px solid var(--line);background:var(--panel);color:var(--fg);padding:0 14px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
button:hover:not(:disabled),.btn:hover{background:var(--hover);border-color:#b9bfc8}
button:active:not(:disabled){background:var(--soft)}
.btn-primary,.btn-primary:hover:not(:disabled){background:var(--primary);color:var(--primary-fg);border-color:var(--primary)}
.btn-primary:hover:not(:disabled){background:#174f8f}
.btn-danger{color:var(--danger);border-color:#e3a5a5}
.btn-danger:hover:not(:disabled){background:var(--danger-soft);border-color:var(--danger)}
button:disabled,.btn[aria-disabled=true]{opacity:.45;cursor:default}
input[type=email],input[type=text],input[type=date],input[type=month],input[type=number],select,textarea{font:inherit;font-size:var(--ctl-fs);min-height:var(--ctl-h);border-radius:var(--btn-radius);border:1px solid var(--line);background:var(--panel);color:var(--fg);padding:0 10px;min-width:0}
select{padding-right:28px;appearance:none;-webkit-appearance:none;background:var(--panel) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%235c636e'/%3E%3C/svg%3E") no-repeat right 10px center}
input[type=date],input[type=month]{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center}
input:focus,select:focus,textarea:focus{border-color:var(--primary);outline:none;box-shadow:0 0 0 2px var(--primary-soft)}
input:disabled{background:var(--soft);color:var(--muted)}
input[aria-invalid=true]{border-color:var(--danger)}
input::placeholder{color:#9aa1ab}
.fld{display:grid;gap:4px;min-width:0}
.fld>label,.fld>.lbl{font-size:13px;font-weight:600;color:var(--fg)}
.fld .opt{font-weight:400;color:var(--muted);font-size:12px;margin-left:4px}
.fld input,.fld select{width:100%}
.err{color:var(--danger);font-size:13px;font-weight:600}
.err:empty{display:none}
code{font-family:var(--mono);font-size:12px;word-break:break-all}

/* ---------- 表紙・QR ---------- */
img.cover{width:72px;height:auto;aspect-ratio:1/1.414;object-fit:cover;border-radius:2px;background:var(--line-soft);flex:none;display:block}
.nocover{width:72px;aspect-ratio:1/1.414;border-radius:2px;background:var(--soft);border:1px solid var(--line);flex:none;display:grid;place-items:center;text-align:center;padding:10%;overflow:hidden;container-type:inline-size}
.nocover span{font-weight:700;font-size:clamp(8px,10cqi,30px);line-height:1.35;word-break:break-word;color:var(--fg)}
.qr{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:12px;max-width:320px;width:100%;margin:0 auto}
.qr svg{display:block;width:100%;height:auto}

/* ---------- 固定ヘッダ(アプリ名 + タブ)。どのページでも同じ位置・同じ並び ---------- */
.adm-top{position:sticky;top:0;z-index:5;background:var(--panel);border-bottom:1px solid var(--line)}
.adm-tabs{display:flex;align-items:stretch;max-width:var(--adm-max);margin:0 auto;padding:0 4px}
.adm-tabs a{flex:1 1 auto;display:flex;align-items:center;justify-content:center;min-height:44px;padding:0 4px;font-size:13px;font-weight:600;color:var(--muted);text-decoration:none;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap}
.adm-tabs a:hover{color:var(--fg);background:var(--hover)}
.adm-tabs a[aria-current=page]{color:var(--primary);border-bottom-color:var(--primary)}
.adm-tabs .brand{display:none}
@media (min-width:900px){
  .adm-tabs{padding:0 var(--gut);gap:4px}
  .adm-tabs a{flex:0 0 auto;padding:0 14px;font-size:14px;min-height:46px}
  .adm-tabs .brand{display:flex;align-items:center;flex:none;margin-right:20px;font-size:13px;font-weight:700;color:var(--fg);white-space:nowrap}
  .adm-tabs .brand small{font-size:inherit;font-weight:400;color:var(--muted);margin-left:6px}
}

/* ---------- 本文。上から「ページ見出し行(タイトル + 右端に主ボタン)」→ パネル ---------- */
.adm-main{max-width:var(--adm-max);margin:0 auto;padding:14px var(--gut) 32px;display:grid;gap:14px;align-content:start}
.adm-head{display:grid;gap:2px}
.adm-back{font-size:13px;margin:0}
.adm-back a{display:inline-flex;align-items:center;min-height:32px;text-decoration:none}
.adm-back a:hover{text-decoration:underline}
.adm-head-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;min-height:var(--ctl-h)}
.adm-head-t{flex:1 1 auto;min-width:0}
.adm-head-t h1{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px}
.adm-sub{font-size:13px;color:var(--muted);display:flex;flex-wrap:wrap;gap:0 12px;margin-top:2px}
.adm-sub b{color:var(--fg);font-weight:600}
.adm-head-a{flex:0 1 auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.panel{min-width:0}
.panel-h{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:10px 14px;border-bottom:1px solid var(--line)}
.panel-h h2{flex:1 1 auto}
.panel-h .aside{font-size:12px;color:var(--muted)}
.panel-b{padding:14px;display:grid;gap:12px}
.panel-f{padding:8px 14px;border-top:1px solid var(--line-soft);font-size:12px;color:var(--muted)}
/* 状態の小さな印(開催中など)。色は意味のあるところだけ */
.badge{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;line-height:1;padding:3px 6px;border-radius:3px;border:1px solid var(--line);color:var(--muted);background:var(--panel);white-space:nowrap}
.badge.ok{color:var(--ok);border-color:#a9d2b1;background:var(--ok-soft)}
.badge.pri{color:var(--primary);border-color:var(--primary-line);background:var(--primary-soft)}
.note{font-size:13px;padding:8px 12px;border:1px solid var(--line);border-left:3px solid var(--warn);background:var(--panel);border-radius:var(--btn-radius)}
.note.bad{border-left-color:var(--danger);color:var(--danger)}
.empty{padding:28px 16px;text-align:center;color:var(--muted)}

/* ---------- 表 ---------- */
.tbl{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.tbl th,.tbl td{padding:8px 12px;border-bottom:1px solid var(--line-soft);text-align:left;vertical-align:middle;height:38px}
.tbl thead th{background:var(--soft);font-size:12px;font-weight:600;color:var(--muted);white-space:nowrap;border-bottom:1px solid var(--line);height:32px;padding-top:6px;padding-bottom:6px}
.tbl tbody tr:hover{background:var(--hover)}
.tbl .num{text-align:right;white-space:nowrap}
.tbl tfoot td{font-weight:700;border-top:1px solid var(--line);border-bottom:0;background:var(--soft)}
.tbl tbody tr:last-child>*{border-bottom:0}
.tbl .none td{color:var(--muted);text-align:center}
.scroll{overflow-x:auto}

/* ---------- 下に固定のツールバー(状態の文字 + 元に戻す + 保存) ---------- */
.adm-bar{position:fixed;left:0;right:0;bottom:0;z-index:4;background:var(--panel);border-top:1px solid var(--line);padding:8px var(--gut) calc(8px + env(safe-area-inset-bottom))}
.adm-bar-in{max-width:var(--adm-max);margin:0 auto;display:flex;gap:8px;align-items:center}
.adm-bar .status{flex:1;min-width:0;font-size:13px;line-height:1.35;color:var(--muted);display:flex;align-items:center;gap:6px}
.adm-bar .status.dirty{color:var(--warn);font-weight:600}
.adm-bar .status.dirty::before{content:"";flex:none;width:7px;height:7px;border-radius:999px;background:currentColor}
.adm-bar .status.bad{color:var(--danger);font-weight:600}
.adm-bar .status.ok{color:var(--ok)}
.adm-bar button{min-height:44px}
.adm-bar .btn-primary{min-width:104px}
@media (min-width:900px){.adm-bar button{min-height:36px}.adm-bar .btn-primary{min-width:140px}}
.has-bar{padding-bottom:84px}

.toast{position:fixed;left:16px;right:16px;bottom:88px;max-width:440px;margin:0 auto;background:#2b3038;color:#fff;padding:10px 14px;border-radius:var(--btn-radius);text-align:center;font-size:14px;z-index:20;box-shadow:0 4px 14px rgba(0,0,0,.18)}
`;

export type AdminPage = "pos" | "report" | "sales" | "events" | "purchase";

/**
 * 管理画面の一番上に固定するヘッダ(PC はアプリ名 + タブ、スマホはタブだけ)。すべての管理ページの body の先頭に置く。
 * posEvent を渡すと「レジ」のタブは ?event= 付きになり、POS がそのイベントを選んだ状態で開く。
 * extra は POS のイベント選択の行のように、タブの下に同じ固定ヘッダとして続ける部品。
 */
export function adminTabs(current: AdminPage, opts: { posEvent?: string; extra?: Html } = {}): Html {
  const tab = (page: AdminPage, href: string, label: string) =>
    html`<a href="${href}"${current === page ? html` aria-current="page"` : ""}>${label}</a>`;
  return html`<header class="adm-top">
  <nav class="adm-tabs" aria-label="管理画面">
    <span class="brand" aria-hidden="true">428lab books<small>管理</small></span>
    ${tab("pos", opts.posEvent ? `/admin?event=${encodeURIComponent(opts.posEvent)}` : "/admin", "レジ")}
    ${tab("report", "/admin/report", "集計")}
    ${tab("sales", "/admin/sales", "売上入力")}
    ${tab("events", "/admin/events", "イベントと価格")}
  </nav>
  ${opts.extra ?? ""}
</header>`;
}

/** 見出しの上に置く戻りリンク(価格表 → イベント一覧、購入の再表示 → レジ)。下の階層のページにだけ 1 つ置く */
export function backLink(href: string, label: string): Html {
  return html`<p class="adm-back"><a href="${href}">← ${label}</a></p>`;
}

/**
 * ページ見出し行。全ページで同じ形にする: [戻りリンク] / タイトル + 補足の 1 行 / 右端に主な操作。
 * title と sub は Html でもよい(価格表のように中に id 付きの span を置くため)。
 */
export function pageHead(o: { title: Html | string; sub?: Html | string | null; back?: { href: string; label: string }; actions?: Html | null }): Html {
  return html`<div class="adm-head">
  ${o.back ? backLink(o.back.href, o.back.label) : ""}
  <div class="adm-head-row">
    <div class="adm-head-t"><h1>${o.title}</h1>${o.sub ? html`<p class="adm-sub">${o.sub}</p>` : ""}</div>
    ${o.actions ? html`<div class="adm-head-a">${o.actions}</div>` : ""}
  </div>
</div>`;
}

/** 管理画面(POS・集計・購入の再表示)のレイアウト。公開面は siteLayout を使う */
export function layout(opts: {
  title: string;
  body: Html;
  head?: Html;
  bodyClass?: string;
  robots?: "index" | "noindex";
  /** OGP と description */
  meta?: { description?: string | null; image?: string | null; type?: "website" | "article" };
}): Html {
  const m = opts.meta;
  return html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="${opts.robots ?? "noindex"}">
<title>${opts.title}</title>
${m?.description ? html`<meta name="description" content="${m.description}">` : ""}
${m
  ? html`<meta property="og:title" content="${opts.title}">
<meta property="og:type" content="${m.type ?? "website"}">
<meta property="og:site_name" content="四谷ラボ BOOKS">
${m.description ? html`<meta property="og:description" content="${m.description}">` : ""}
${m.image ? html`<meta property="og:image" content="${m.image}">` : ""}
<meta name="twitter:card" content="${m.image ? "summary_large_image" : "summary"}">`
  : ""}
<meta name="theme-color" content="#ffffff">
<style>${raw(BASE_CSS)}</style>
${opts.head ?? ""}
</head>
<body${opts.bodyClass ? html` class="${opts.bodyClass}"` : ""}>${opts.body}</body>
</html>`;
}

// ---------- 公開面(旧サイト books.428lab.net の Layout.astro / Header.astro を写したもの) ----------

export const SITE_NAME = "四谷ラボ BOOKS";
/** 公開 URL。canonical と OGP・シェアの URL はこの origin で組む */
export const SITE_ORIGIN = "https://books.428lab.net";
const DEFAULT_DESC = "四谷ラボで頒布した書籍の情報です。";

/** 公開面の価格表記(旧サイトと同じ全角の円記号)。0 は「無料」 */
export function priceJa(n: number): string {
  return n === 0 ? "無料" : `￥${n.toLocaleString("ja-JP")}`;
}

/** 旧サイトの SNS アイコン(Layout.astro と [id].astro にインラインで書かれていたもの) */
const SVG_X = `<svg class="w-6 h-6" width="27" height="25" viewBox="0 0 27 25" fill="none" xmlns="http://www.w3.org/2000/svg" ><title>X</title><path d="M20.7915 0.860352H24.8397L15.9957 11.0671L26.4 24.9561H18.2535L11.8728 16.5325L4.57194 24.9561H0.521318L9.98092 14.0389L0 0.860352H8.35333L14.1209 8.55988L20.7915 0.860352ZM19.3708 22.5095H21.6139L7.13447 3.17849H4.72735L19.3708 22.5095Z" class="svg-fill-1"></path></svg>`;
const SVG_FACEBOOK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1021" ><title>Facebook</title><path class="svg-fill-1" d="M1024,515C1024,232.23,794.77,3,512,3S0,232.23,0,515c0,255.55,187.23,467.37,432,505.78V663H302V515H432V402.2C432,273.88,508.44,203,625.39,203c56,0,114.61,10,114.61,10V339H675.44c-63.6,0-83.44,39.47-83.44,80v96H734L711.3,663H592v357.78C836.77,982.37,1024,770.55,1024,515Z" transform="translate(0 -3)"></path><path class="svg-fill-2" d="M711.3,660,734,512H592V416c0-40.49,19.84-80,83.44-80H740V210s-58.59-10-114.61-10C508.44,200,432,270.88,432,399.2V512H302V660H432v357.78a517.58,517.58,0,0,0,160,0V660Z" transform="translate(0 -3)"></path></svg>`;
const SVG_BLUESKY = `<svg class="w-6 h-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 568 501" ><title>Bluesky</title><path d="M123.121 33.664C188.241 82.553 258.281 181.68 284 234.873c25.719-53.192 95.759-152.32 160.879-201.21C491.866-1.611 568-28.906 568 57.947c0 17.346-9.945 145.713-15.778 166.555-20.275 72.453-94.155 90.933-159.875 79.748C507.222 323.8 536.444 388.56 473.333 453.32c-119.86 122.992-172.272-30.859-185.702-70.281-2.462-7.227-3.614-10.608-3.631-7.733-.017-2.875-1.169.506-3.631 7.733-13.43 39.422-65.842 193.273-185.702 70.281-63.111-64.76-33.89-129.52 80.986-149.071-65.72 11.185-139.6-7.295-159.875-79.748C9.945 203.659 0 75.291 0 57.946 0-28.906 76.135-1.612 123.121 33.664Z" class="svg-fill-1"></path></svg>`;
const SVG_NOSTTER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><title>nostter</title><path d="M71.2,54.4c10-0.1,18.2,3.7,25.2,10.3c4.9,4.6,9.8,9.2,14,14.5c5,6.3,6.9,18.5-1.5,25.4c-6,5-12.9,7.3-20.8,5.2 c-1.5-0.4-2.9-0.9-4.3-1.5c-3.6-1.6-6.7-0.9-9.3,2c-2.9,3.2-6.3,5.7-9.8,7.9c-6.7,4.3-13.7,3.9-20.4,0.4c-6.4-3.4-8.9-9.4-8.6-16.5 c0.3-6.2,0.7-12.5,2.3-18.5c2.4-9.2,6.5-17.5,14.4-23.4C58.1,56.1,64.4,54.1,71.2,54.4z M89.5,15c-3.9-5.7-9.1-9.4-16.3-8.2 c-7,1.2-10.9,6-12.8,12.6c-1.8,6.5-0.9,12.8,2.3,18.7c5.1,9.4,15.9,12.5,23.5,6.8c5.3-4,7.2-9.7,7.3-16.2 C93.6,23.7,92.3,19.1,89.5,15z M52.7,45.4c1.9-9.9-1.6-18-9.3-24c-4.7-3.7-10.3-5.1-16.2-2.5c-5.6,2.5-8.4,7.1-9.1,13 c-0.9,7.9,1.7,14.7,7.3,20.3c3.5,3.6,7.9,5.5,11.1,5.6C45.4,57.7,51.3,52.9,52.7,45.4z M108.2,31.2C97.8,35.5,93,50.3,98.9,59.9 c3.9,6.3,10.9,8.3,17.6,4.9c9.3-4.7,13.6-18.9,8.1-27.8c-2.5-4.1-6.3-6.8-11.4-6.8C111.4,30.2,109.8,30.6,108.2,31.2z M33.6,80.3 c2-10.2-6.1-21.1-16.9-23.1C9.4,55.9,2.8,60.4,1.3,67.5C-1,78.8,9.2,91.1,20.7,91.1C27.4,91,32.3,87,33.6,80.3z" class="svg-fill-1"></path></svg>`;
/** ヘッダの「コード」のアイコン(旧サイトに無い項目なので鍵の線画。色は他のアイコンと同じ黄) */
const SVG_KEY = `<svg viewBox="0 0 24 24" fill="none" stroke="#FBC600" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/></svg>`;

/**
 * SHARE の 4 つ(旧サイトと同じ URL 形式)。dl の class だけ置き場所で変える(l-footer-share / c-book-share)。
 * data-share-origin: workers.dev などで動いているあいだは site.js が表示中の origin に差し替える。
 */
export function shareList(cls: string, title: string, path: string): Html {
  const url = `${SITE_ORIGIN}${path}`;
  const text = encodeURI(`${title}\n${url}`);
  return html`<dl class="${cls}" data-share-origin="${SITE_ORIGIN}">
  <dt>SHARE</dt>
  <dd><a href="https://twitter.com/intent/tweet?text=${text}" target="_blank" rel="noopener">${raw(SVG_X)}</a></dd>
  <dd><a href="https://www.facebook.com/sharer/sharer.php?u=${url}" target="_blank" rel="noopener">${raw(SVG_FACEBOOK)}</a></dd>
  <dd><a href="https://bsky.app/intent/compose?text=${text}" target="_blank" rel="noopener">${raw(SVG_BLUESKY)}</a></dd>
  <dd><a href="https://nostter.app/post?content=${text}" target="_blank" rel="noopener">${raw(SVG_NOSTTER)}</a></dd>
</dl>`;
}

/** 旧 Header.astro。トップではロゴを h1 にし、TOP の項目を出さない */
export function siteHeader(isIndex: boolean): Html {
  const logo = html`<a href="/"><img src="/site/logo.svg" alt="${SITE_NAME}"></a>`;
  return html`<header class="l-header">
  ${isIndex ? html`<h1 class="l-header-logo">${logo}</h1>` : html`<div class="l-header-logo">${logo}</div>`}
  <nav class="l-header-nav">
    <ul>
      ${isIndex ? "" : html`<li><a href="/" class="l-header-anchor"><i><img src="/site/icon-home.svg" alt=""></i><span>TOP</span></a></li>`}
      <li><a href="/#NEW" class="l-header-anchor"><i><img src="/site/icon-new.svg" alt=""></i><span>新作</span></a></li>
      <li><a href="/#BACKNO" class="l-header-anchor"><i><img src="/site/icon-book.svg" alt=""></i><span>既刊一覧</span></a></li>
      <li><a href="/#code" class="l-header-anchor"><i>${raw(SVG_KEY)}</i><span>コード</span></a></li>
    </ul>
  </nav>
</header>`;
}

/**
 * 公開面のレイアウト(旧 Layout.astro)。ヘッダは各ページの本文側で置く(旧サイトと同じ)。
 * share を false にするとフッタの SHARE を出さない(購入者ページの URL を共有させないため)。
 */
export function siteLayout(opts: {
  /** ページ名。null ならサイト名だけ */
  title: string | null;
  /** canonical に使うサイト内のパス(例: /book/tbf18) */
  path: string;
  body: Html;
  description?: string | null;
  /** OGP 画像のサイト内パスか URL。無ければ既定の /site/ogp.png */
  ogp?: string | null;
  isIndex?: boolean;
  robots?: "index" | "noindex";
  share?: boolean;
  /** Swiper(メインビジュアル・紙面サンプル)を読むか */
  swiper?: boolean;
}): Html {
  const metaTitle = opts.title ? `${opts.title} | ${SITE_NAME}` : SITE_NAME;
  const metaDesc = opts.description || DEFAULT_DESC;
  const metaOgp = new URL(opts.ogp || "/site/ogp.png", SITE_ORIGIN).toString();
  const canonical = new URL(opts.path, SITE_ORIGIN).toString();
  return html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${opts.robots === "noindex" ? html`<meta name="robots" content="noindex">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:domain" content="books.428lab.net">
<meta property="og:locale" content="ja_JP">
<meta name="twitter:site" content="@lab_428">
<meta property="og:type" content="${opts.isIndex ? "website" : "article"}">
<meta property="og:site_name" content="四谷ラボ">
<meta property="og:title" content="${metaTitle}">
<meta property="og:image" content="${metaOgp}">
<title>${metaTitle}</title>
<meta property="og:description" content="${metaDesc}">
<meta name="description" content="${metaDesc}">
${opts.robots === "noindex" ? "" : html`<meta property="og:url" content="${canonical}">
<link rel="canonical" href="${canonical}">`}
<link rel="icon alternate" type="image/x-icon" href="/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,100..900;1,100..900&family=Noto+Sans+JP:wght@100..900&display=swap" rel="stylesheet">
${opts.swiper ? html`<link rel="stylesheet" href="${assetUrl("swiper.css")}">` : ""}
<link rel="stylesheet" href="${assetUrl("site.css")}">
</head>
<body>
<div id="pagewrap" class="page-wrap">
${opts.body}
<footer class="l-footer">
  ${opts.share === false ? html`<div></div>` : shareList("l-footer-share", metaTitle, opts.path)}
  <p class="l-footer-copyright">&copy; 2026 <a href="https://428lab.net/" target="_blank" rel="noopener">四谷ラボ</a></p>
</footer>
</div>
${opts.swiper ? html`<script src="${assetUrl("swiper.js")}" defer></script>` : ""}
<script src="${assetUrl("site.js")}" defer></script>
</body>
</html>`;
}
