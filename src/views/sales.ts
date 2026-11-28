/**
 * 売上の後入力 /admin/sales(技術書典のマーケット・後払いなど、POS を通らずに売れた分を「イベント × 月 × 品目 × 数量」で入れる)。
 * - 見出し行: イベントの選択と月の切り替え(前へ / 月 / 次へ)。選び直すと GET /admin/sales?event=&month= で開き直す
 * - 本 × 3 種類(紙・電子・紙+電子)の表。各セルは数量の入力と、単価(そのイベントの価格)・金額。価格未定の品目は入力できない
 * - スマホでは本ごとのブロックに組み替える(マークアップは 1 つの <table>。価格表と同じ考え方)
 * 保存・変更の印・合計の更新は src/client/sales.client.js(/admin/sales.js)。id・class・data-* は両方で揃える。
 * データの形は src/lib/sales.ts の SalesGrid。
 */
import { html, raw } from "hono/html";
import type { EventSummary } from "../lib/events";
import { KINDS } from "../lib/events";
import type { SalesBookRow, SalesCell, SalesGrid } from "../lib/sales";
import { adminTabs, dateTimeJa, type Html, layout, pageHead, yen } from "./layout";

const KIND_LABEL = { paper: "紙", ebook: "電子", set: "紙+電子" } as const;

const SALES_CSS = `
.sales-pick{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.sales-pick label{font-size:13px;font-weight:600;color:var(--muted)}
.sales-pick select{max-width:260px}
.sales-pick .mon{display:inline-flex;align-items:center;gap:4px}
.sales-pick .mon .btn{padding:0 10px;font-weight:500}
.sales-pick input[type=month]{width:9.5em;font-variant-numeric:tabular-nums}
.sales-pick .grp{display:inline-flex;align-items:center;gap:6px}
.months{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:13px;color:var(--muted)}
.months .k{font-weight:600}
.months a{font-variant-numeric:tabular-nums;text-decoration:none}
.months a:hover{text-decoration:underline}
.months a[aria-current=page]{color:var(--fg);font-weight:700}
.months a span{color:var(--muted);font-weight:400;margin-left:3px}

/* 表(PC): 本 | 紙 | 電子 | 紙+電子 | 計 */
.stbl td.c{width:21%}
.stbl th.c,.stbl td.c{padding-left:10px;padding-right:10px}
.stbl .bk{display:flex;gap:10px;align-items:center;min-width:0}
.stbl .bk img.cover,.stbl .bk .nocover{width:26px;padding:0}
.stbl .bk .title{font-weight:600;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.stbl .bk .sub{font-size:12px;color:var(--muted)}
.qc{display:flex;align-items:center;gap:8px}
.qc input{width:72px;flex:none;text-align:right;font-variant-numeric:tabular-nums}
.qc .calc{min-width:0;font-size:12px;line-height:1.35;color:var(--muted);font-variant-numeric:tabular-nums;display:grid}
.qc .amt{color:var(--fg);font-weight:600}
.qc .amt:empty{display:none}
.qc .was{color:var(--warn)}
.qc .was:empty{display:none}
.qc .vacant{font-size:12px;color:var(--muted)}
td.c.dirty input{border-color:var(--warn);background:var(--warn-soft)}
td.c.dirty .kl::after{content:"変更";margin-left:6px;font-size:11px;color:var(--warn);font-weight:700}
td.c.invalid input{border-color:var(--danger);background:var(--danger-soft)}
td.c.invalid .calc{color:var(--danger)}
td.c.off .qc input{border-style:dashed}
.stbl .kl{display:none}
.stbl td.rt{white-space:nowrap}
.stbl td.rt .q{display:block;font-size:12px;color:var(--muted);font-weight:400}

/* スマホ: 本ごとのブロック。tr をブロック、td を「種類 | 入力 | 金額」の行にする */
@media (max-width:899px){
  .stbl,.stbl tbody,.stbl tfoot,.stbl tr,.stbl th,.stbl td{display:block}
  .stbl thead{display:none}
  .stbl tbody tr{padding:10px 12px;border-bottom:1px solid var(--line)}
  .stbl tbody tr:hover{background:none}
  .stbl th,.stbl td{border:0;height:auto;padding:0}
  .stbl tbody th{padding-bottom:6px}
  .stbl td.c{width:auto;padding:4px 0}
  .stbl .kl{display:block;font-size:13px;font-weight:600;width:64px;flex:none}
  .qc input{width:84px}
  .stbl td.rt{display:flex;justify-content:space-between;font-size:13px;padding-top:6px;margin-top:4px;border-top:1px dashed var(--line-soft)}
  .stbl td.rt .q{display:inline;font-size:13px;margin-right:8px}
  .stbl td.rt::before{content:"この本の計";color:var(--muted);font-weight:400}
  .stbl tfoot tr{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:var(--soft)}
  .stbl tfoot td{background:none;border:0}
  .stbl tfoot td.c,.stbl tfoot td.lead-f{display:none}
  .stbl tfoot td.rt{border:0;margin:0;padding:0;width:100%}
  .stbl tfoot td.rt::before{content:"この月の合計";font-weight:700;color:var(--fg)}
}
`;

function nextMonth(m: string, d: number): string {
  const [y, mm] = m.split("-").map(Number);
  const t = y! * 12 + (mm! - 1) + d;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** 単価(入れてあればそのときの単価、無ければいまの価格)と金額の表示。sales.client.js の calc と同じ */
function calcLine(c: SalesCell): { unit: string; amt: string; was: string } {
  if (c.price_jpy === null && c.quantity === 0) return { unit: "", amt: "", was: "" };
  const unit = c.quantity > 0 && c.unit_price_jpy !== null ? c.unit_price_jpy : c.price_jpy;
  const was = c.quantity > 0 && c.unit_price_jpy !== null && c.price_jpy !== null && c.unit_price_jpy !== c.price_jpy ? `保存し直すと ${yen(c.price_jpy)}` : "";
  return { unit: unit === null ? "" : `@${yen(unit)}`, amt: c.quantity > 0 && unit !== null ? yen(unit * c.quantity) : "", was };
}

function cellAmount(c: SalesCell): number {
  return c.quantity > 0 ? c.quantity * (c.unit_price_jpy ?? c.price_jpy ?? 0) : 0;
}

function cell(b: SalesBookRow, c: SalesCell, eventId: string): Html {
  const id = `q-${b.id}-${c.kind}`;
  const off = c.price_jpy === null;
  const k = calcLine(c);
  return html`<td class="c${off ? " off" : ""}" data-kind="${c.kind}" data-price="${c.price_jpy ?? ""}" data-unit="${c.unit_price_jpy ?? ""}">
  <div class="qc">
    <label class="kl" for="${id}"><span class="vh">${b.title} の</span>${KIND_LABEL[c.kind]}</label>
    <input type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" id="${id}" data-book="${b.id}" data-kind="${c.kind}"
      data-saved="${c.quantity || ""}" value="${c.quantity || ""}" placeholder="${off ? "—" : "0"}"${off ? " disabled" : ""}>
    <span class="calc">${off
      ? html`<span class="vacant">${c.variant_id ? "価格未定" : "品目なし"}${c.quantity ? `(入力済み ${c.quantity})` : ""}</span><a href="/admin/events/${eventId}">価格表で決める</a>`
      : html`<span class="unit">${k.unit}</span><span class="amt">${k.amt}</span><span class="was">${k.was}</span>`}</span>
  </div>
</td>`;
}

function row(b: SalesBookRow, eventId: string): Html {
  const q = b.cells.reduce((a, c) => a + c.quantity, 0);
  const amt = b.cells.reduce((a, c) => a + cellAmount(c), 0);
  return html`<tr data-book-row="${b.id}">
  <th scope="row">
    <div class="bk">
      ${b.cover_url ? html`<img class="cover" src="${b.cover_url}" alt="" loading="lazy">` : html`<div class="nocover" aria-hidden="true"></div>`}
      <div><div class="title">${b.title}</div>${b.event_label ? html`<div class="sub">${b.event_label}</div>` : ""}</div>
    </div>
  </th>
  ${b.cells.map((c) => cell(b, c, eventId))}
  <td class="num rt"><span class="q">${q} 冊</span><b class="a">${yen(amt)}</b></td>
</tr>`;
}

export function salesPage(p: { events: EventSummary[]; grid: SalesGrid | null }): Html {
  const g = p.grid;
  if (!g) {
    const body = html`
${adminTabs("sales")}
<main class="adm-main">
  ${pageHead({ title: "売上の後入力" })}
  <p class="panel empty">イベントがありません。先に「イベントと価格」で追加してください。</p>
</main>`;
    return layout({ title: "売上の後入力 | 428lab books", body });
  }
  const ev = g.event.id;
  const prev = nextMonth(g.month, -1);
  const next = nextMonth(g.month, 1);
  const totals = KINDS.map((k) => g.books.reduce((a, b) => {
    const c = b.cells.find((x) => x.kind === k);
    return c ? { q: a.q + c.quantity, amt: a.amt + cellAmount(c) } : a;
  }, { q: 0, amt: 0 }));
  const allQ = totals.reduce((a, t) => a + t.q, 0);
  const allAmt = totals.reduce((a, t) => a + t.amt, 0);
  const picker = html`<form method="get" action="/admin/sales" class="sales-pick" id="pick">
  <span class="grp"><label for="pick-event">イベント</label>
  <select id="pick-event" name="event">${p.events.map((e) => html`<option value="${e.id}"${e.id === ev ? " selected" : ""}>${e.name}</option>`)}</select></span>
  <span class="grp mon"><label for="pick-month">月</label>
  <a class="btn" href="/admin/sales?event=${ev}&month=${prev}" aria-label="前の月(${prev})">‹ 前へ</a>
  <input type="month" id="pick-month" name="month" value="${g.month}" required>
  <a class="btn" href="/admin/sales?event=${ev}&month=${next}" aria-label="次の月(${next})">次へ ›</a></span>
  <button type="submit" id="pick-go">表示</button>
</form>`;
  const body = html`
${adminTabs("sales", { posEvent: ev })}
<main class="adm-main has-bar" data-page="sales" data-event="${ev}" data-month="${g.month}">
  ${pageHead({
    title: "売上の後入力",
    sub: html`<span>${g.event.name} · ${g.month}</span><span id="updated">${g.updated_at ? `最終更新 ${dateTimeJa(g.updated_at)}` : "この月はまだ入力がありません"}</span>`,
    actions: picker,
  })}
  <nav class="months" id="months" aria-label="入力のある月">
    <span class="k">入力のある月</span>
    ${g.months.length
      ? g.months.map((m) => html`<a href="/admin/sales?event=${ev}&month=${m.month}"${m.month === g.month ? html` aria-current="page"` : ""}>${m.month}<span>${m.quantity} 冊</span></a>`)
      : html`<span>まだありません</span>`}
  </nav>
  <section class="panel" aria-labelledby="stbl-h">
    <div class="panel-h"><h2 id="stbl-h">${g.month} に売れた数</h2><span class="aside">単価はこのイベントの価格。保存した時点の価格で記録します</span></div>
    ${g.books.length === 0
      ? html`<p class="empty">本がありません。</p>`
      : html`<table class="tbl stbl" id="stable">
      <thead><tr><th scope="col">本</th>${KINDS.map((k) => html`<th scope="col" class="c">${KIND_LABEL[k]}</th>`)}<th scope="col" class="num">計</th></tr></thead>
      <tbody>${g.books.map((b) => row(b, ev))}</tbody>
      <tfoot><tr><td class="lead-f">合計</td>${totals.map((t, i) => html`<td class="c num" data-total="${KINDS[i]}">${t.q} 冊 · ${yen(t.amt)}</td>`)}<td class="num rt" id="grand"><span class="q">${allQ} 冊</span><b class="a">${yen(allAmt)}</b></td></tr></tfoot>
    </table>`}
  </section>
</main>
<div class="adm-bar" role="region" aria-label="保存">
  <div class="adm-bar-in">
    <p id="status" class="status" role="status" aria-live="polite">変更はありません</p>
    <button type="button" id="revert" hidden>元に戻す</button>
    <button type="button" id="save" class="btn-primary" disabled>保存</button>
  </div>
</div>
<script src="/admin/sales.js" defer></script>`;
  return layout({ title: `売上の後入力 ${g.event.name} ${g.month} | 428lab books`, body, head: html`<style>${raw(SALES_CSS)}</style>` });
}
