/**
 * 購入の再表示 /admin/purchases/:id(QR をもう一度出す・取り消す)。POS の「履歴」から開く。
 * 上から「← レジに戻る」→ 見出し行(購入 ID + 右端に取り消し)→ 2 列(左: 明細の表と合計、右: QR とコード)。スマホでは縦に積む。
 */
import { html, raw } from "hono/html";
import type { IssuedTicket } from "../lib/purchase";
import { formatCode } from "../lib/code";
import { adminTabs, dateJa, dateTimeJa, type Html, layout, pageHead, yen } from "./layout";

const PURCHASE_CSS = `
.pur{display:grid;gap:14px}
@media (min-width:900px){.pur{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);align-items:start}}
.pur .tbl tfoot td{font-size:16px}
.tk{display:grid;gap:10px;justify-items:center;text-align:center}
.tk .code{font-family:var(--mono);font-size:20px;font-weight:700;letter-spacing:.06em}
.tk .k{font-size:12px;color:var(--muted)}
.tk code{display:block;color:var(--muted);text-align:left;width:100%;padding:8px;background:var(--soft);border-radius:var(--btn-radius)}
.pur-void button{min-height:var(--ctl-h)}
`;

const KIND: Record<string, string> = { paper: "紙", ebook: "電子", set: "紙+電子" };
const PAY: Record<string, string> = { cash: "現金", paypay: "PayPay", tbf_postpay: "技術書典後払い", other: "その他" };

export type PurchaseRow = { id: string; payment_method: string; total_jpy: number; created_at: number; voided_at: number | null; note: string | null; event_name: string };
export type PurchaseItemRow = { title: string; kind: string; quantity: number; unit_price_jpy: number };

export function purchasePage(d: { p: PurchaseRow; items: PurchaseItemRow[]; ticket: IssuedTicket | null; qrSvg: string | null }): Html {
  const { p, items, ticket } = d;
  const pay = PAY[p.payment_method] ?? p.payment_method;
  const voidForm = p.voided_at
    ? null
    : html`<form method="post" action="/admin/purchases/${p.id}/void" class="pur-void" onsubmit="return confirm('取り消します。券も無効になります。')">
        <button class="btn-danger" type="submit">この購入を取り消す</button>
      </form>`;
  const body = html`
${adminTabs("purchase")}
<main class="adm-main">
  ${pageHead({
    back: { href: "/admin", label: "レジに戻る" },
    title: html`購入 <span class="tnum">${p.id}</span>${p.voided_at ? html`<span class="badge">取り消し済み</span>` : ""}`,
    sub: html`<span>${p.event_name}</span><span class="tnum">${dateTimeJa(p.created_at)}</span><span>${pay}</span>`,
    actions: voidForm,
  })}
  ${p.voided_at ? html`<p class="note bad">この購入は ${dateTimeJa(p.voided_at)} に取り消されています。${p.note ?? ""}</p>` : ""}
  <div class="pur">
    <section class="panel">
      <div class="panel-h"><h2>明細</h2></div>
      <table class="tbl">
        <thead><tr><th>本</th><th>種類</th><th class="num">単価</th><th class="num">数量</th><th class="num">金額</th></tr></thead>
        <tbody>
          ${items.map((it) => html`<tr><td>${it.title}</td><td>${KIND[it.kind] ?? it.kind}</td><td class="num">${yen(it.unit_price_jpy)}</td><td class="num">${it.quantity}</td><td class="num">${yen(it.unit_price_jpy * it.quantity)}</td></tr>`)}
        </tbody>
        <tfoot><tr><td colspan="4">合計</td><td class="num">${yen(p.total_jpy)}</td></tr></tfoot>
      </table>
    </section>
    <section class="panel">
      <div class="panel-h"><h2>ダウンロード券</h2>${ticket ? html`<span class="aside">期限 ${dateJa(ticket.exp)} まで</span>` : ""}</div>
      ${ticket && d.qrSvg
        ? html`<div class="panel-b tk">
        <div class="qr">${raw(d.qrSvg)}</div>
        <div><div class="k">ダウンロードコード</div><div class="code">${formatCode(ticket.token)}</div></div>
        <code>${ticket.url}</code>
      </div>`
        : html`<p class="empty">${p.voided_at ? "取り消したため、券はありません。" : "紙のみのお買い上げ。ダウンロード券はありません。"}</p>`}
    </section>
  </div>
</main>`;
  return layout({ title: `購入 ${p.id} | 428lab books`, body, head: html`<style>${raw(PURCHASE_CSS)}</style>` });
}
