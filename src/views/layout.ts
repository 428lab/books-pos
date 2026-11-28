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
 * 全画面で共通の土台の CSS(トークン・ボタン・カード・入力欄・QR)。
 * 管理画面(POS・集計・購入詳細)はこれだけで描く。公開面は siteLayout(旧サイトの SCSS)を使い、これは読まない。
 */
const BASE_CSS = `
:root{
  --bg:#faf8f4;--fg:#3d3935;--muted:#6a645d;--card:#fff;--line:#e5dfd5;--soft:#f2eee7;
  --accent:#0065b0;--accent-fg:#fff;--link:#2f61b5;
  --brand:#d80011;--brand-fg:#fff;--yellow:#fbc600;--yellow-fg:#3d3935;
  --danger:#c0392b;--ok:#2f855a;--warn:#b7791f;
  --focus:#0065b0;--shadow:0 1px 2px rgba(61,57,53,.06),0 6px 20px rgba(61,57,53,.07);
  --radius:14px;--btn-radius:10px;
  --font:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif;
  --font-en:var(--font);--font-head:var(--font);
  --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color-scheme:light dark;
}
@media (prefers-color-scheme:dark){:root{
  --bg:#151413;--fg:#f1ede7;--muted:#aaa39a;--card:#201e1c;--line:#38332e;--soft:#2a2724;
  --accent:#5aa9ff;--accent-fg:#06182b;--link:#8db9ff;
  --brand:#ff5a64;--brand-fg:#1a0204;--yellow:#fbc600;--yellow-fg:#1d1b18;
  --danger:#ff7a6b;--ok:#5fcf93;--warn:#f0b14a;--focus:#8db9ff;--shadow:0 1px 2px rgba(0,0,0,.4);
}}
*{box-sizing:border-box}
[hidden]{display:none !important}
html{-webkit-text-size-adjust:100%;scroll-padding-top:76px}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.7 var(--font);-webkit-font-smoothing:antialiased}
.wrap{max-width:560px;margin:0 auto;padding:16px}
h1{font-size:20px;line-height:1.4;margin:0 0 4px}
h2{font-size:16px;line-height:1.45;margin:0}
h3{font-size:15px;line-height:1.45;margin:0}
p{margin:0}
.muted{color:var(--muted)}
a{color:var(--link);text-underline-offset:.18em}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.small{font-size:13px}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:14px}
button,.btn{font:inherit;font-size:16px;font-weight:600;line-height:1.3;min-height:44px;border-radius:var(--btn-radius);border:1px solid var(--line);background:var(--card);color:var(--fg);padding:0 16px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:background .15s,border-color .15s}
button:hover:not(:disabled),.btn:hover{border-color:var(--muted)}
.btn-primary{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.btn-primary:hover:not(:disabled){filter:brightness(1.08);border-color:var(--accent)}
.btn-danger{color:var(--danger);border-color:var(--danger)}
button:disabled{opacity:.45;cursor:default}
img.cover{width:72px;height:auto;aspect-ratio:1/1.414;object-fit:cover;border-radius:4px;background:var(--line);flex:none;display:block}
.nocover{width:72px;aspect-ratio:1/1.414;border-radius:4px;background:var(--soft);border:1px solid var(--line);flex:none;display:grid;place-items:center;text-align:center;padding:10%;overflow:hidden;container-type:inline-size}
/* 表紙の無い本は書名だけの仮の表紙にする */
.nocover span{font-family:var(--font-head);font-weight:700;font-size:clamp(8px,10cqi,30px);line-height:1.35;word-break:break-word;color:var(--fg)}
.row{display:flex;gap:12px;align-items:flex-start}
.stack{display:grid;gap:12px}
.notice{border-left:4px solid var(--warn);padding:10px 12px;background:var(--card);border-radius:8px}
.notice-ok{border-left-color:var(--ok)}
input[type=email],input[type=text]{font:inherit;font-size:16px;min-height:48px;border-radius:var(--btn-radius);border:1.5px solid var(--line);background:var(--card);color:var(--fg);padding:0 14px;flex:1;min-width:0}
input[type=email]:focus,input[type=text]:focus{border-color:var(--accent);outline:none;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 30%,transparent)}
input::placeholder{color:var(--muted);opacity:.8}
#code form,#code form>*{min-width:0}
code{font-family:var(--mono);font-size:13px;word-break:break-all}
.qr{background:#fff;border-radius:12px;padding:12px;max-width:360px;width:100%;margin:0 auto}
.qr svg{display:block;width:100%;height:auto}
.chip{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;line-height:1;padding:5px 9px;border-radius:999px;background:var(--soft);color:var(--fg);white-space:nowrap}
/* 管理画面で共通の行き先(POS / 集計 / イベントと価格)。POS では .adm-menu(≡)に畳む */
.adm-nav{display:flex;flex-wrap:wrap;gap:4px;margin:0 -10px;font-size:14px}
.adm-nav a{display:inline-flex;align-items:center;min-height:40px;padding:0 10px;border-radius:999px;color:var(--muted);font-weight:600;text-decoration:none}
.adm-nav a:hover{color:var(--fg)}
.adm-nav a[aria-current=page]{background:var(--soft);color:var(--fg)}
.adm-nav a.back{color:var(--link)}
details.adm-menu{position:relative;flex:none}
.adm-menu>summary{list-style:none;cursor:pointer;min-height:44px;min-width:44px;padding:0 12px;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--line);border-radius:999px;background:var(--card);font-size:14px;font-weight:600}
.adm-menu>summary::-webkit-details-marker{display:none}
.adm-menu>summary::before{content:"";width:16px;height:12px;background:linear-gradient(currentColor 0 2px,transparent 2px 5px,currentColor 5px 7px,transparent 7px 10px,currentColor 10px 12px)}
.adm-menu[open]>summary{border-color:var(--fg)}
.adm-menu .sheet{position:absolute;right:0;top:calc(100% + 6px);min-width:240px;background:var(--card);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);padding:6px;display:grid;z-index:6}
.adm-menu .sheet a{display:flex;align-items:center;gap:8px;min-height:46px;padding:0 12px;border-radius:8px;color:var(--fg);text-decoration:none;font-weight:600}
.adm-menu .sheet a:hover{background:var(--soft)}
.adm-menu .sheet a .sub{font-size:12px;color:var(--muted);font-weight:400;margin-left:auto}
.adm-menu .sheet hr{border:0;border-top:1px solid var(--line);margin:4px 8px}
`;

export type AdminPage = "pos" | "report" | "events" | "purchase";

/**
 * 管理画面で共通の行き先。すべての管理ページの上に同じ並びで置き、いまの画面に印を付ける。
 * back を渡すと先頭に「← …」を足す(価格表 → イベント一覧 など)。
 */
export function adminNav(current: AdminPage, opts: { back?: { href: string; label: string }; /** POS に行くときに選んでおくイベント */ posEvent?: string } = {}): Html {
  const item = (page: AdminPage, href: string, label: string) =>
    html`<a href="${href}"${current === page ? html` aria-current="page"` : ""}>${label}</a>`;
  const back = opts.back;
  return html`<nav class="adm-nav" aria-label="管理画面">
  ${back ? html`<a class="back" href="${back.href}">← ${back.label}</a>` : ""}
  ${item("pos", opts.posEvent ? `/admin?event=${encodeURIComponent(opts.posEvent)}` : "/admin", "POS(レジ)")}
  ${item("report", "/admin/report", "集計")}
  ${item("events", "/admin/events", "イベントと価格")}
</nav>`;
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
<meta name="theme-color" content="#faf8f4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#151413" media="(prefers-color-scheme: dark)">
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
