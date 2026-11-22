import { html } from "hono/html";
import { coverUrl, type Html, layout, yen } from "./layout";

export type CatalogBook = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  event_label: string | null;
  published_on: string | null;
  cover_key: string | null;
  description: string | null;
  market_url: string | null;
  booth_url: string | null;
  prices: { paper: number | null; ebook: number | null; set: number | null };
};

const CATALOG_CSS = `
.books{display:grid;gap:14px;list-style:none;margin:0;padding:0}
@media (min-width:640px){.books{grid-template-columns:1fr 1fr}}
.book{display:grid;grid-template-columns:96px 1fr;gap:12px}
.book img.cover,.book .nocover{width:96px}
.prices{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:6px}
.prices span{white-space:nowrap}
.prices b{font-weight:600}
.links{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.links a{font-size:14px;min-height:36px;padding:0 10px}
.desc{font-size:14px;margin-top:6px}
.hero{padding:8px 0 4px}
`;

function priceLine(label: string, price: number | null): Html | "" {
  if (price === null) return "";
  return html`<span>${label} <b>${price === 0 ? "無料" : yen(price)}</b></span>`;
}

export function catalogPage(books: CatalogBook[]): Html {
  const body = html`
<div class="wrap stack">
  <header class="hero">
    <p class="muted small">四谷ラボ(428lab)</p>
    <h1>四谷ラボの本</h1>
    <p class="muted small">技術書典で頒布してきた同人誌の一覧です。電子版はイベント会場で QR のダウンロード券をお渡ししています。</p>
  </header>
  ${books.length === 0 ? html`<p class="card muted">まだ本が登録されていません。</p>` : ""}
  <ul class="books">
    ${books.map((b) => {
      const cover = coverUrl(b.cover_key);
      return html`<li class="card book">
        ${cover ? html`<img class="cover" src="${cover}" alt="${b.title} の表紙" loading="lazy">` : html`<div class="nocover"></div>`}
        <div style="min-width:0">
          <h2>${b.title}</h2>
          ${b.subtitle ? html`<p class="muted small">${b.subtitle}</p>` : ""}
          <p class="muted small">${[b.event_label, b.published_on ? `${b.published_on.replace(/-/g, "/")} 発行` : null].filter(Boolean).join(" ・ ")}</p>
          ${b.description ? html`<p class="desc">${b.description}</p>` : ""}
          <div class="prices small">
            ${priceLine("紙", b.prices.paper)}
            ${priceLine("電子", b.prices.ebook)}
            ${priceLine("紙 + 電子", b.prices.set)}
          </div>
          ${b.market_url || b.booth_url
            ? html`<div class="links">
                ${b.market_url ? html`<a class="btn" href="${b.market_url}" rel="noopener">技術書典マーケット</a>` : ""}
                ${b.booth_url ? html`<a class="btn" href="${b.booth_url}" rel="noopener">BOOTH</a>` : ""}
              </div>`
            : ""}
        </div>
      </li>`;
    })}
  </ul>
  <footer class="muted small" style="padding:8px 0 24px">
    <a href="https://428lab.net/" rel="noopener">428lab.net</a>
  </footer>
</div>`;
  return layout({ title: "四谷ラボの本 | 428lab books", body, head: html`<style>${CATALOG_CSS}</style>`, robots: "index" });
}
