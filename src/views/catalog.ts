/**
 * 公開面のトップ(旧サイト index.astro)。
 * Header → MainVisual → News → ダウンロードコード → New Arrivals → Already Published の順。
 * クラス名と入れ子は旧サイトの components/index/*.astro と同じにして、取り込んだ SCSS がそのまま効くようにしてある。
 */
import { html } from "hono/html";
import type { CatalogBook } from "../lib/catalog";
import type { CodeForm, CodeFormError } from "../lib/code";
import type { SiteData } from "../lib/site";
import { bookTitleHtml, coverOrPlaceholder, marketItems, sampleModal } from "./book";
import { type Html, priceJa, siteHeader, siteLayout } from "./layout";

export const CODE_NOTICE: Record<CodeFormError, string> = {
  invalid: "コードの形式が違います。英数字 10 文字(例: abcde-fghjk)です。",
  not_found: "このコードは見つかりませんでした。打ち間違いがないか確認してください。",
  limit: "試行回数が多すぎます。15 分ほど待ってからもう一度お試しください。",
};

/**
 * ダウンロードコードの入力欄。旧サイトには無い部品なので、見出しは News と同じ「英語メイン + 日本語サブ」で揃える。
 * 契約: section#code、form post /code、input#code-input[name=code]、エラーは CODE_NOTICE。
 */
export function codeForm(code: CodeForm): Html {
  return html`<section class="c-code" id="code" aria-labelledby="code-title">
  <h2 class="c-code-head" id="code-title">
    <span class="c-code-head__main">Download</span>
    <span class="c-code-head__sub">電子版のダウンロード</span>
  </h2>
  <form class="c-code-form" method="post" action="/code">
    <label class="c-code-form__label" for="code-input">ダウンロードコードをお持ちの方</label>
    <p class="c-code-form__hint">会場でお渡しした QR の下に書かれている 10 文字のコードを入れると、電子版のダウンロードページが開きます。</p>
    ${code.error ? html`<p class="c-code-form__error" role="alert">${CODE_NOTICE[code.error]}</p>` : ""}
    <div class="c-code-form__field">
      <input type="text" id="code-input" name="code" value="${code.value}" placeholder="abcde-fghjk" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20" required${code.error ? html` aria-invalid="true"` : ""}>
      <button class="c-code-form__btn" type="submit">開く</button>
    </div>
  </form>
</section>`;
}

/** 旧 MainVisual.astro。Swiper Element の代わりにクラス API 用の DOM(site.js が初期化する) */
function mainVisual(items: SiteData["mv"]): Html {
  return html`<div class="c-mv swiper js-mv">
  <div class="swiper-wrapper">
    ${items.map(
      (item) => html`<div class="swiper-slide">
      <a href="${item.href}">
        <picture>
          <source media="(max-width: 768px)" srcset="${item.sp}">
          <img src="${item.pc}" alt="">
        </picture>
      </a>
    </div>`,
    )}
  </div>
</div>`;
}

/** 旧 News.astro */
function news(items: SiteData["news"]): Html {
  return html`<div class="c-news">
  <h2 class="c-news-head">
    <span class="c-news-head__main">News</span>
    <span class="c-news-head__sub">お知らせ</span>
  </h2>
  <div class="c-news-list">
    ${items.map((item) =>
      item.href
        ? html`<a href="${item.href}" class="c-news-item"><span class="c-news-item__date">${item.date}</span><span class="c-news-item__body">${item.body}</span></a>`
        : html`<a class="c-news-item c-news-item--disabled"><span class="c-news-item__date">${item.date}</span><span class="c-news-item__body">${item.body}</span></a>`,
    )}
  </div>
</div>`;
}

/** 旧 NewBook.astro */
function newBook(b: CatalogBook): Html {
  const p = b.prices;
  return html`<div class="c-new-item">
  <div class="c-new-item__body">
    <div class="c-new-media">
      ${coverOrPlaceholder(b)}
      ${b.sample_urls.length ? html`<div class="c-new-sample">${sampleModal(b)}</div>` : ""}
    </div>
    <div class="c-new-detail">
      <h3 class="c-new-title">${bookTitleHtml(b)}</h3>
      ${(b.detail.spaces ?? []).map((s) => html`<dl class="c-new-event"><dt>${s.event}</dt><dd>${s.space}</dd></dl>`)}
      ${p.set !== null
        ? html`<dl class="c-new-price"><dt>紙＋電子版：</dt><dd>${priceJa(p.set)}</dd></dl>`
        : p.paper !== null
          ? html`<dl class="c-new-price"><dt>頒布価格：</dt><dd>${priceJa(p.paper)}</dd></dl>`
          : ""}
      <div class="c-new-digital">
        ${p.ebook !== null ? html`<dl class="c-new-digital__price"><dt>電子版：</dt><dd>${priceJa(p.ebook)}</dd></dl>` : ""}
      </div>
      ${b.market_url || b.booth_url
        ? html`<div class="c-new-online">
        <h4 class="c-new-online__head">オンライン頒布</h4>
        <ul class="c-new-online__lineup">${marketItems(b, "c-new-online__btn")}</ul>
      </div>`
        : ""}
      ${b.description ? html`<p class="c-new-caption">${b.description}</p>` : ""}
      <div class="c-new-link">
        <a href="/book/${b.id}" class="c-new-link__btn">本の詳細はこちら</a>
      </div>
    </div>
  </div>
</div>`;
}

/** 旧 Backno.astro。無償配布物には「無償配布」の札を足す */
function backno(b: CatalogBook): Html {
  return html`<a href="/book/${b.id}" class="c-backno-item">
  <div class="c-backno-media">${coverOrPlaceholder(b)}</div>
  <div class="c-backno-detail">
    <h3 class="c-backno-title">${b.subtitle ? `${b.title} ${b.subtitle}` : b.title}</h3>
    ${b.is_free ? html`<p class="c-backno-online c-backno-online--free">無償配布</p>` : ""}
    ${b.market_url || b.booth_url ? html`<p class="c-backno-online">オンライン頒布あり</p>` : ""}
    ${b.description ? html`<p class="c-backno-desc">${b.description}</p>` : ""}
    <div class="c-backno-link">
      <span class="c-backno-link__btn">本の詳細はこちら</span>
    </div>
  </div>
</a>`;
}

export function catalogPage(p: { books: CatalogBook[]; code?: CodeForm; site: SiteData }): Html {
  const code = p.code ?? { value: "", error: null };
  // 新作は最新回の、表紙がある本。無償配布物や表紙の無い本は既刊一覧に回す
  const fresh = p.books.filter((b) => b.is_new && b.cover_key && !b.is_free);
  const rest = p.books.filter((b) => !fresh.includes(b));
  const body = html`${siteHeader(true)}
<div class="p-index-wrap">
  ${p.site.mv.length
    ? html`<div class="p-index-hero">
    <div class="p-index-hero__body">${mainVisual(p.site.mv)}</div>
  </div>`
    : ""}

  ${p.site.news.length ? html`<div class="p-index-news" id="NEWS">${news(p.site.news)}</div>` : ""}

  <div class="p-index-code">${codeForm(code)}</div>

  ${fresh.length
    ? html`<div class="p-index-new" id="NEW">
    <h2 class="p-index-new-head">
      <span class="p-index-new-head__main">New Arrivals</span>
      <span class="p-index-new-head__sub">新作</span>
    </h2>
    ${fresh.map(newBook)}
  </div>`
    : ""}

  <div class="p-index-backno" id="BACKNO">
    <h2 class="p-index-backno-head">
      <span class="p-index-backno-head__main">Already Published</span>
      <span class="p-index-backno-head__sub">既刊一覧</span>
    </h2>
    <div class="c-backno">
      ${rest.map(backno)}
    </div>
  </div>
</div>`;
  // OGP は旧サイトと同じく既定の画像(/site/ogp.png)
  return siteLayout({ title: null, path: "/", body, isIndex: true, swiper: true });
}
