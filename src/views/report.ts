/**
 * 集計 /admin/report の画面。
 * 上から「見出し行(イベントの選択 + CSV)」→ 3 つの数(会場(POS)/ 後から入力 / 合計)→ 4 つの表(PC は 2 列)。
 * 会場(POS)の売上と、後から入れた売上(技術書典など。src/lib/sales.ts)を並べ、合計を出す。
 */
import { html, raw } from "hono/html";
import type { SalesSummary } from "../lib/sales";
import { adminTabs, type Html, layout, pageHead, yen } from "./layout";

const REPORT_CSS = `
.rep-pick{display:flex;align-items:center;gap:6px}
.rep-pick label{font-size:13px;font-weight:600;color:var(--muted)}
.rep-pick select{max-width:260px}
.kpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));background:var(--panel);border:1px solid var(--line);border-radius:var(--radius)}
.kpi>div{padding:10px 12px;min-width:0}
.kpi>div+div{border-left:1px solid var(--line-soft)}
.kpi .k{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kpi .v{font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.3;white-space:nowrap}
.kpi .s{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.kpi .all .v{color:var(--primary)}
@media (min-width:900px){.kpi>div{padding:14px 18px}.kpi .v{font-size:24px}}
.rep-grid{display:grid;gap:14px}
@media (min-width:900px){.rep-grid{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}}
`;

export const PAY_LABEL: Record<string, string> = { cash: "現金", paypay: "PayPay", tbf_postpay: "技術書典後払い", other: "その他" };
export const KIND_LABEL: Record<string, string> = { paper: "紙", ebook: "電子", set: "紙+電子" };

export type EventRow = { id: string; name: string; starts_on: string | null; ends_on: string | null };
export type PayRow = { payment_method: string; purchases: number; amount: number };
export type ItemRow = { book_id: string; title: string; kind: string; quantity: number; amount: number };

export function reportPage(d: {
  events: EventRow[];
  event: EventRow;
  byPay: PayRow[];
  byItem: ItemRow[];
  voided: number;
  tickets: { issued: number; downloads: number };
  sales: SalesSummary;
}): Html {
  const { event, sales } = d;
  const posPurchases = d.byPay.reduce((a, r) => a + r.purchases, 0);
  const posAmount = d.byPay.reduce((a, r) => a + (r.amount ?? 0), 0);
  const none = (n: number, text: string) => html`<tr class="none"><td colspan="${n}">${text}</td></tr>`;
  const itemRows = (rows: { title: string; kind: string; quantity: number; amount: number }[]) =>
    rows.map((r) => html`<tr><td>${r.title}</td><td>${KIND_LABEL[r.kind] ?? r.kind}</td><td class="num">${r.quantity}</td><td class="num">${yen(r.amount ?? 0)}</td></tr>`);
  const picker = html`<form method="get" action="/admin/report" class="rep-pick">
  <label for="rep-event">イベント</label>
  <select id="rep-event" name="event" onchange="this.form.submit()">${d.events.map((e) => html`<option value="${e.id}"${e.id === event.id ? " selected" : ""}>${e.name}</option>`)}</select>
  <noscript><button type="submit">表示</button></noscript>
</form>
<a class="btn btn-primary" href="/admin/report.csv?event=${event.id}" title="1 行 = 購入 1 品目。後から入力した分は月ごとに 1 行">CSV をダウンロード</a>`;
  const body = html`
${adminTabs("report", { posEvent: event.id })}
<main class="adm-main">
  ${pageHead({ title: "集計", sub: html`<span>${event.name}</span><span>取り消し ${d.voided} 件(集計から除外)</span><span>券の発行 ${d.tickets.issued} 枚 · ダウンロード ${d.tickets.downloads} 回</span>`, actions: picker })}
  <div class="kpi">
    <div><div class="k">会場(POS)</div><div class="v">${yen(posAmount)}</div><div class="s">${posPurchases} 件</div></div>
    <div><div class="k">後から入力</div><div class="v">${yen(sales.amount)}</div><div class="s">${sales.quantity} 冊</div></div>
    <div class="all"><div class="k">合計</div><div class="v">${yen(posAmount + sales.amount)}</div><div class="s">${event.name}</div></div>
  </div>
  <div class="rep-grid">
    <section class="panel">
      <div class="panel-h"><h2>決済手段別</h2><span class="aside tnum">会場 ${yen(posAmount)} / ${posPurchases} 件</span></div>
      <table class="tbl">
        <thead><tr><th>決済手段</th><th class="num">件数</th><th class="num">金額</th></tr></thead>
        <tbody>
          ${d.byPay.length === 0 && sales.quantity === 0 ? none(3, "まだ売上がありません") : ""}
          ${d.byPay.map((r) => html`<tr><td>${PAY_LABEL[r.payment_method] ?? r.payment_method}</td><td class="num">${r.purchases}</td><td class="num">${yen(r.amount ?? 0)}</td></tr>`)}
          ${sales.quantity > 0 ? html`<tr><td>後から入力(技術書典など)</td><td class="num">${sales.quantity} 冊</td><td class="num">${yen(sales.amount)}</td></tr>` : ""}
        </tbody>
      </table>
    </section>
    <section class="panel">
      <div class="panel-h"><h2>商品別(会場)</h2></div>
      <div class="scroll">
      <table class="tbl">
        <thead><tr><th>本</th><th>種類</th><th class="num">数量</th><th class="num">金額</th></tr></thead>
        <tbody>
          ${d.byItem.length === 0 ? none(4, "まだ売上がありません") : ""}
          ${itemRows(d.byItem)}
        </tbody>
      </table>
      </div>
    </section>
    <section class="panel">
      <div class="panel-h"><h2>後から入れた売上(月別)</h2><span class="aside">月を押すと売上入力で開きます</span></div>
      <table class="tbl">
        <thead><tr><th>月</th><th class="num">冊数</th><th class="num">金額</th></tr></thead>
        <tbody>
          ${sales.by_month.length === 0 ? none(3, "まだありません") : ""}
          ${sales.by_month.map((m) => html`<tr><td><a href="/admin/sales?event=${event.id}&month=${m.month}">${m.month}</a></td><td class="num">${m.quantity}</td><td class="num">${yen(m.amount)}</td></tr>`)}
        </tbody>
        ${sales.by_month.length ? html`<tfoot><tr><td>合計</td><td class="num">${sales.quantity}</td><td class="num">${yen(sales.amount)}</td></tr></tfoot>` : ""}
      </table>
    </section>
    <section class="panel">
      <div class="panel-h"><h2>商品別(後から入力)</h2></div>
      <div class="scroll">
      <table class="tbl">
        <thead><tr><th>本</th><th>種類</th><th class="num">数量</th><th class="num">金額</th></tr></thead>
        <tbody>
          ${sales.by_item.length === 0 ? none(4, "まだありません") : ""}
          ${itemRows(sales.by_item)}
        </tbody>
      </table>
      </div>
    </section>
  </div>
</main>`;
  return layout({ title: `集計 ${event.name} | 428lab books`, body, head: html`<style>${raw(REPORT_CSS)}</style>` });
}
