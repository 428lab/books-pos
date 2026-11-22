import { html } from "hono/html";
import type { DownloadableBook, TicketRow } from "../lib/ticket";
import { coverUrl, dateJa, type Html, layout } from "./layout";

export type MailStatus = "sent" | "invalid" | "limit" | "error";

const MAIL_NOTICE: Record<MailStatus, string> = {
  sent: "送りました。届かないときは迷惑メールフォルダも確認してください。",
  invalid: "メールアドレスの形式を確認してください。",
  limit: "本日の送信回数の上限(1 日 3 通)に達しました。明日またお試しください。",
  error: "送信できませんでした。しばらくしてからもう一度お試しください。",
};

export function buyerPage(p: { ticket: TicketRow; books: DownloadableBook[]; ticketPath: string; mailStatus?: MailStatus }): Html {
  const { ticket, books } = p;
  const query = p.ticketPath.includes("?") ? p.ticketPath.slice(p.ticketPath.indexOf("?")) : "";
  const body = html`
<div class="wrap stack">
  <header>
    <p class="muted small">四谷ラボ(428lab)</p>
    <h1>電子版のダウンロード</h1>
    <p class="muted small">${ticket.event_name} でのご購入。期限: ${dateJa(ticket.exp)} まで</p>
  </header>
  ${books.length === 0 ? html`<p class="card">この券で落とせる電子版はありません。</p>` : ""}
  <ul class="stack" style="list-style:none;margin:0;padding:0">
    ${books.map((b) => {
      const remaining = Math.max(0, ticket.max_downloads_per_book - b.downloaded);
      const cover = coverUrl(b.cover_key);
      return html`<li class="card row">
        ${cover ? html`<img class="cover" src="${cover}" alt="">` : html`<div class="nocover"></div>`}
        <div style="flex:1;min-width:0" class="stack">
          <div>
            <h2>${b.title}</h2>
            ${b.subtitle ? html`<p class="muted small">${b.subtitle}</p>` : ""}
            ${b.event_label ? html`<p class="muted small">${b.event_label}</p>` : ""}
          </div>
          <form method="post" action="/d/${ticket.id}/files/${b.id}${query}" data-remaining="${remaining}">
            <button class="btn-primary" type="submit" ${remaining <= 0 ? "disabled" : ""}>PDF をダウンロード</button>
            <p class="small muted" style="margin-top:6px">残り <span class="remaining">${remaining}</span> 回 / ${ticket.max_downloads_per_book} 回</p>
          </form>
        </div>
      </li>`;
    })}
  </ul>
  <section class="card stack small">
    <p>この URL は購入者ご本人のものです。他の人に送らないでください。あとで落とせるよう、このページをブックマークしておくと安心です。</p>
  </section>
  <section class="card stack small" id="mail">
    <form method="post" action="/d/${ticket.id}/mail${query}" class="stack">
      <label for="email"><b>この URL を自分のメールに送る</b></label>
      ${p.mailStatus ? html`<p class="notice ${p.mailStatus === "sent" ? "notice-ok" : ""}">${MAIL_NOTICE[p.mailStatus]}</p>` : ""}
      <div class="row">
        <input type="email" id="email" name="email" required placeholder="you@example.com" autocomplete="email" inputmode="email" maxlength="254">
        <button type="submit">送る</button>
      </div>
      <p class="muted">1 日 3 通まで。アドレスは保存せず、送った記録だけ残します。</p>
    </form>
  </section>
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
  return layout({ title: "電子版のダウンロード | 428lab books", body });
}

export function ticketErrorPage(p: { title: string; detail: string }): Html {
  const body = html`
<div class="wrap stack">
  <p class="muted small">四谷ラボ(428lab)</p>
  <h1>${p.title}</h1>
  <p class="card">${p.detail}</p>
</div>`;
  return layout({ title: `${p.title} | 428lab books`, body });
}
