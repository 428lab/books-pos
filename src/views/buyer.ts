/**
 * 購入者ページ(電子版のダウンロード)と券のエラーページ。
 * 旧サイトに無いページなので、旧サイトの部品の作法(英語メイン + 日本語サブの見出し、白い角丸の箱、赤い丸ボタン)で組む。
 * スタイルは src/styles/object/project/_buyer-page.scss。
 */
import { html, raw } from "hono/html";
import type { DownloadableBook, FailureView, TicketRow } from "../lib/ticket";
import { coverUrl, dateJa, type Html, siteHeader, siteLayout } from "./layout";

export type MailStatus = "sent" | "invalid" | "limit" | "error";

const MAIL_NOTICE: Record<MailStatus, string> = {
  sent: "送りました。届かないときは迷惑メールフォルダも確認してください。",
  invalid: "メールアドレスの形式を確認してください。",
  limit: "本日の送信回数の上限(1 日 3 通)に達しました。明日またお試しください。",
  error: "送信できませんでした。しばらくしてからもう一度お試しください。",
};

const DL_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>`;

export function buyerPage(p: { ticket: TicketRow; books: DownloadableBook[]; ticketPath: string; mailStatus?: MailStatus; code: string; mailEnabled?: boolean }): Html {
  const { ticket, books } = p;
  const query = p.ticketPath.includes("?") ? p.ticketPath.slice(p.ticketPath.indexOf("?")) : "";
  const body = html`${siteHeader(false)}
<div class="p-buyer-wrap">
  <div class="p-buyer">
    <h1 class="c-book-head p-buyer-head">
      <span class="c-book-head__main">Download</span>
      <span class="c-book-head__sub">電子版のダウンロード</span>
    </h1>
    <p class="p-buyer-lead">${ticket.event_name} でのご購入ありがとうございます。下のボタンから PDF を保存してください。</p>

    ${books.length === 0 ? html`<p class="p-buyer-empty">この券で落とせる電子版はありません。</p>` : ""}
    <ul class="p-buyer-list">
      ${books.map((b) => {
        const unlimited = ticket.max_downloads_per_book <= 0; // 0 は回数無制限
        const remaining = unlimited ? 0 : Math.max(0, ticket.max_downloads_per_book - b.downloaded);
        const cover = coverUrl(b.cover_key);
        return html`<li class="p-buyer-item">
        <div class="p-buyer-item__media">
          ${cover
            ? html`<img src="${cover}" alt="${b.title} の表紙">`
            : html`<div class="c-cover-placeholder" role="img" aria-label="${b.title}(表紙の画像はありません)"><span class="c-cover-placeholder__title" aria-hidden="true">${b.title}</span><span class="c-cover-placeholder__brand" aria-hidden="true">四谷ラボ</span></div>`}
        </div>
        <div class="p-buyer-item__detail">
          ${b.event_label ? html`<p class="p-buyer-item__event">${b.event_label}</p>` : ""}
          <h2 class="p-buyer-item__title">${b.subtitle ? html`${b.title}<br>${b.subtitle}` : b.title}</h2>
          <form method="post" action="/d/${ticket.id}/files/${b.id}${query}" ${unlimited ? "" : raw(`data-remaining="${remaining}"`)} class="p-buyer-item__form">
            <button class="btn-primary" type="submit" ${!unlimited && remaining <= 0 ? "disabled" : ""}>${raw(DL_ICON)}PDF をダウンロード</button>
            ${unlimited
              ? html`<p class="p-buyer-item__left">回数の制限はありません</p>`
              : html`<p class="p-buyer-item__left">残り <span class="remaining">${remaining}</span> 回 / ${ticket.max_downloads_per_book} 回</p>`}
          </form>
        </div>
      </li>`;
      })}
    </ul>

    <section class="p-buyer-code" aria-label="ダウンロードコードと期限">
      <dl class="p-buyer-code__unit"><dt>ダウンロードコード</dt><dd class="p-buyer-code__code">${p.code}</dd></dl>
      <dl class="p-buyer-code__unit"><dt>ダウンロード期限</dt><dd class="p-buyer-code__exp">${dateJa(ticket.exp)} まで</dd></dl>
      <p class="p-buyer-code__note">トップページの「ダウンロードコードをお持ちの方」にこのコードを入れると、いつでもこのページを開けます。</p>
    </section>

    <p class="p-buyer-caution">この URL とコードは購入者ご本人のものです。他の人に送らないでください。あとで落とせるよう、ブックマークしておくと安心です。</p>

    ${p.mailEnabled === false ? "" : html`<section class="p-buyer-mail" id="mail">
      <form method="post" action="/d/${ticket.id}/mail${query}">
        <label class="p-buyer-mail__label" for="email">この URL を自分のメールに送る</label>
        ${p.mailStatus ? html`<p class="p-buyer-mail__notice${p.mailStatus === "sent" ? " is-ok" : ""}" role="status">${MAIL_NOTICE[p.mailStatus]}</p>` : ""}
        <div class="p-buyer-mail__field">
          <input type="email" id="email" name="email" required placeholder="you@example.com" autocomplete="email" inputmode="email" maxlength="254">
          <button class="p-buyer-btn p-buyer-btn--small" type="submit">送る</button>
        </div>
        <p class="p-buyer-mail__note">1 日 3 通まで。アドレスは保存せず、送った記録だけ残します。</p>
      </form>
    </section>`}
  </div>
</div>
<script>
document.querySelectorAll('form[data-remaining]').forEach(function(f){
  f.addEventListener('submit', function(){
    var n = Number(f.dataset.remaining) - 1;
    f.dataset.remaining = String(n);
    f.querySelector('.remaining').textContent = String(Math.max(0, n));
    if (n <= 0) setTimeout(function(){ f.querySelector('button').disabled = true; }, 0);
  });
});
</script>`;
  // 券の URL は共有させない: SHARE を出さず、検索にも載せない
  return siteLayout({ title: "電子版のダウンロード", path: "/", body, robots: "noindex", share: false });
}

/**
 * 券のエラーページ。
 * URL が無効(書き換え)・形が崩れている(切れた)ときは「Invalid URL」の見出しにして、直し方を順に示す。
 * それ以外(期限切れ・失効・記録なし)は「Sorry」で、連絡先への案内だけにする。
 */
export function ticketErrorPage(p: Pick<FailureView, "kind" | "title" | "detail">): Html {
  const urlTrouble = p.kind === "invalid" || p.kind === "broken";
  const steps = urlTrouble
    ? html`<ol class="p-buyer-steps" aria-label="試してほしいこと">
      <li>購入時の QR コードを、もう一度カメラで読み取る</li>
      <li>メールなどで受け取った URL を、途中で切らずにそのまま開く(手で打ち直さない)</li>
      <li>5 文字-5 文字の<b>ダウンロードコード</b>をお持ちなら、トップページで入力する</li>
    </ol>`
    : "";
  const body = html`${siteHeader(false)}
<div class="p-buyer-wrap">
  <div class="p-buyer p-buyer--error${urlTrouble ? " p-buyer--invalid" : ""}" data-kind="${p.kind}">
    <h1 class="c-book-head p-buyer-head">
      <span class="c-book-head__main">${urlTrouble ? "Invalid URL" : "Sorry"}</span>
      <span class="c-book-head__sub">${p.title}</span>
    </h1>
    <p class="p-buyer-lead">${p.detail}</p>
    ${steps}
    <div class="p-buyer-acts">
      <a class="p-buyer-btn" href="/#code">${urlTrouble ? "コードを入れる" : "コードを入れ直す"}</a>
      <a class="p-buyer-btn p-buyer-btn--ghost" href="/">トップへ</a>
    </div>
  </div>
</div>`;
  return siteLayout({ title: p.title, path: "/", body, robots: "noindex", share: false });
}
