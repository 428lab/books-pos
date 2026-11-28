/**
 * 書籍詳細(旧サイト pages/book/[id].astro)と、トップと共有する本の部品(表紙・紙面サンプル・オンライン頒布)。
 * クラス名と入れ子は旧サイトの components/book/*.astro と同じ。
 */
import { html } from "hono/html";
import type { CatalogBook } from "../lib/catalog";
import { coverUrl, type Html, priceJa, shareList, SITE_NAME, siteHeader, siteLayout } from "./layout";

/** 見出しの書名。旧サイトは h1 に <br> 入りの文字列を持っていたので、ここでは「title<br>subtitle」で組む */
export function bookTitleHtml(b: { title: string; subtitle: string | null }): Html {
  return b.subtitle ? html`${b.title}<br>${b.subtitle}` : html`${b.title}`;
}

/** 表紙。無い本(無償配布物など)は書名入りの仮表紙(CSS で描く) */
export function coverOrPlaceholder(b: CatalogBook, lazy = true): Html {
  const src = coverUrl(b.cover_key);
  if (src) return html`<img src="${src}" alt=""${lazy ? html` loading="lazy"` : ""}>`;
  return html`<div class="c-cover-placeholder" role="img" aria-label="${b.title}(表紙の画像はありません)">
  <span class="c-cover-placeholder__title" aria-hidden="true">${b.title}</span>
  ${b.subtitle ? html`<span class="c-cover-placeholder__sub" aria-hidden="true">${b.subtitle}</span>` : ""}
  <span class="c-cover-placeholder__brand" aria-hidden="true">四谷ラボ</span>
</div>`;
}

/** 旧 Market.astro。URL のある売り場だけ出す */
export function marketItems(b: CatalogBook, btnClass: string): Html {
  const items: [string, string | null][] = [
    ["技術書典マーケット", b.market_url],
    ["BOOTH", b.booth_url],
  ];
  return html`${items
    .filter((i): i is [string, string] => !!i[1])
    .map(([name, url]) => html`<li><a href="${url}" target="_blank" rel="noopener" class="${btnClass}">${name}</a></li>`)}`;
}

/** 旧 Sample.astro。開閉と Swiper の初期化は site.js(.js-sample ごとに独立) */
export function sampleModal(b: CatalogBook): Html {
  return html`<div class="js-sample">
  <div class="swiperModalButton">
    <button type="button" class="modalOpen">紙面サンプル</button>
  </div>
  <div class="modal" role="dialog" aria-modal="true" aria-label="${b.title} の紙面サンプル">
    <div class="modal__overlay modalClose"></div>
    <div class="modal__content">
      <div class="modal_inner">
        <div class="modal__close-btn modalClose" role="button" tabindex="0" aria-label="閉じる"><span class="lineClose"></span></div>
        <div class="swiper modalInSlider">
          <div class="swiper-wrapper">
            ${b.sample_urls.map(
              (u, i) => html`<div class="swiper-slide modalInSlider">
              <p class="swiperBody"><img src="${u}" alt="紙面サンプル ${i + 1}" loading="lazy"></p>
            </div>`,
            )}
          </div>
        </div>
      </div>
      <div class="swiper-button-prev"></div>
      <div class="swiper-button-next"></div>
    </div>
  </div>
</div>`;
}

/** 旧 MemberItem.astro。http(s) の URL だけリンクにし、それ以外は文字のまま */
function memberItem(m: NonNullable<CatalogBook["detail"]["members"]>[number]): Html {
  const isUrl = (u: string) => /^https?:\/\/[\w/:%#$@&?()~.=+-]+$/.test(u);
  return html`<h3 class="c-member-head custom-font-color--secondary">${m.role}</h3>
<div class="c-member-wrap">
  ${m.people.map(
    (person) => html`<div class="c-member-unit">
    <h4>${person.name}</h4>
    <ul>
      ${person.links.map((l) =>
        isUrl(l.url) ? html`<li><a href="${l.url}" target="_blank" rel="noopener">${l.label || l.url}</a></li>` : html`<li>${l.label || l.url}</li>`,
      )}
    </ul>
  </div>`,
  )}
</div>`;
}

/** 書籍詳細。旧サイトの個別ページの全セクション(サンプル・紹介・目次・書いた人・リンク・正誤)を持つ */
export function bookPage(p: { book: CatalogBook; others: CatalogBook[] }): Html {
  const b = p.book;
  const d = b.detail;
  const path = `/book/${b.id}`;
  const pr = b.prices;
  // long_description は改行で段落に分ける。無ければ description を 1 段落で
  const paras = (d.long_description ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!paras.length && b.description) paras.push(b.description);
  const toc = d.toc ?? [];
  const members = d.members ?? [];
  const links = d.links ?? [];
  const errata = d.errata ?? [];

  const body = html`${siteHeader(false)}
<div class="p-book-wrap">
  <div class="c-book-block">
    <div class="c-book-block__cover">
      ${coverOrPlaceholder(b, false)}
      ${b.sample_urls.length ? sampleModal(b) : ""}
    </div>
    <div class="c-book-block__info">
      ${shareList("c-book-share", `${b.title} | ${SITE_NAME}`, path)}
      <h1 class="c-book-block__title">${bookTitleHtml(b)}</h1>
      ${(d.spaces ?? []).map(
        (s) => html`<dl class="c-book-event"><dt class="custom-bg-color--primary">${s.event}</dt><dd class="custom-font-color--primary">${s.space}</dd></dl>`,
      )}
      ${pr.set !== null
        ? html`<dl class="c-book-price"><dt>紙＋電子版</dt><dd>${priceJa(pr.set)}</dd></dl>`
        : pr.paper !== null
          ? html`<dl class="c-book-price"><dt>頒布価格</dt><dd>${priceJa(pr.paper)}</dd></dl>`
          : ""}
      ${pr.ebook !== null ? html`<dl class="c-book-price c-book-price--digital"><dt>電子版</dt><dd>${priceJa(pr.ebook)}</dd></dl>` : ""}
      ${b.market_url || b.booth_url
        ? html`<div class="c-book-online">
        <h2 class="c-book-online__head">オンライン</h2>
        <ul class="c-book-online__lineup">${marketItems(b, "c-book-online__btn")}</ul>
      </div>`
        : ""}
    </div>

    ${paras.length
      ? html`<div class="c-book-block__detail">
      ${paras.map((t) => html`<p class="c-book-caption">${t}</p>`)}
    </div>`
      : ""}

    ${toc.length
      ? html`<div class="c-book-index">
      <h2 class="c-book-head">
        <span class="c-book-head__main">Index</span>
        <span class="c-book-head__sub">目次</span>
      </h2>
      <div class="c-book-index__items">
        ${toc.map(
          (t) => html`<div class="c-book-index__unit">
          <h3>${t.section}</h3>
          <ul>${t.items.map((i) => html`<li>${i}</li>`)}</ul>
        </div>`,
        )}
      </div>
    </div>`
      : ""}

    ${members.length
      ? html`<div class="c-book-member">
      <h2 class="c-book-head">
        <span class="c-book-head__main">Writers</span>
        <span class="c-book-head__sub">書いた人たち</span>
      </h2>
      <div class="c-book-member__items">${members.map(memberItem)}</div>
    </div>`
      : ""}

    ${links.length
      ? html`<div class="c-book-link">
      <h2 class="c-book-head">
        <span class="c-book-head__main">Link</span>
        <span class="c-book-head__sub">本誌内で紹介したサイト一覧</span>
      </h2>
      <div class="c-book-link__items">
        ${links.map(
          (l) => html`<a href="${l.url}" target="_blank" rel="noopener">
          <dl>
            ${l.page !== null && l.page !== undefined ? html`<dt>P.${l.page}</dt>` : ""}
            <dd><span>${l.name}</span></dd>
          </dl>
        </a>`,
        )}
      </div>
    </div>`
      : ""}

    ${errata.length
      ? html`<div class="c-book-errata">
      <h2 class="c-book-head">
        <span class="c-book-head__main">Errata</span>
        <span class="c-book-head__sub">正誤情報</span>
      </h2>
      <div class="c-book-errata__items">
        ${errata.map(
          (e) => html`<dl class="c-book-errata__unit">
          <dt>${e.target}</dt>
          <dd class="c-book-errata__error"><span>誤</span><span>${e.error}</span></dd>
          <dd class="c-book-errata__correct"><span>正</span><span>${e.correct}</span></dd>
        </dl>`,
        )}
      </div>
    </div>`
      : ""}
  </div>
</div>`;

  return siteLayout({
    title: b.title,
    path,
    body,
    description: b.description ?? b.subtitle,
    // 旧サイトは本ごとの ogp.jpg を持っていたが、ここでは表紙を使う
    ogp: coverUrl(b.cover_key),
    swiper: b.sample_urls.length > 0,
  });
}
