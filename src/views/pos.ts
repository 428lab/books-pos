import { html, raw } from "hono/html";
import { adminTabs, type Html, layout } from "./layout";

const POS_CSS = `
/* POS(レジ)。会場のスマホで片手操作するのが主なので、業務系のトーンでも押す物は 44px 以上を保つ。
 * PC 幅では本の行を「書名 | 3 つのボタン」の横並びにし、決済バーを横一列にまとめる。
 * id と class 名は src/client/pos.client.js が参照しているので変えない */
:root{--adm-max:1120px}
body{padding-bottom:150px}
/* PC でも POS の押す物は大きめのまま(会場でノート PC を使うときも押し間違えない) */
.top button,.top select,.bar button,.overlay button{min-height:44px;font-size:15px}
/* 固定ヘッダの 2 行目: イベントの選択・通信の状態・履歴 */
.top{max-width:var(--adm-max);margin:0 auto;padding:6px var(--gut) 8px;display:flex;gap:8px;align-items:center;border-top:1px solid var(--line-soft)}
.top .lbl{flex:none;font-size:13px;font-weight:600;color:var(--muted)}
.top select{flex:1;min-width:0}
@media (min-width:900px){.top select{flex:0 1 420px}.top .sp{flex:1}}
.top .badge-btn{flex:none;padding:0 12px;font-size:14px}
.top .badge-btn.warn{border-color:var(--danger);color:var(--danger);background:var(--danger-soft)}
.top .badge-btn.quiet{color:var(--muted)}
#net{flex:none;font-size:12px;font-weight:700;color:#fff;background:var(--danger);padding:4px 8px;border-radius:3px}
#net:not(.off){display:none}
/* 価格がどのイベントのものかの 1 行。小さく、スクロールで流れてよい */
.pricenote{max-width:var(--adm-max);margin:0 auto;padding:10px var(--gut) 0;font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:0 6px;align-items:center}
.pricenote>*+*::before{content:"·";margin-right:6px;color:var(--line)}
.pricenote b{color:var(--fg);font-weight:600}
.pricenote a{font-weight:600}
/* 券の期限を過ぎたイベント(電子版を含む購入は確定できない)。pos.client.js が .warn を付け外しする */
.pricenote .warn{color:var(--danger);font-weight:600}
/* 商品: 本ごとの行。1 つのパネルに罫線で区切って並べる */
.grid{max-width:var(--adm-max);margin:8px auto 0;padding:0 var(--gut)}
.grid-in{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius)}
.grid .empty{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius)}
.book{padding:12px 12px 12px;display:grid;gap:10px;border-bottom:1px solid var(--line-soft)}
.book:last-child{border-bottom:0}
.book .head{display:flex;gap:10px;align-items:center;min-width:0}
.book .head h2{font-size:14px;line-height:1.35;font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.book .head .lbl{font-size:12px;color:var(--muted);line-height:1.3}
.book .head img,.book .head .nocover{width:30px;max-width:30px;padding:0;flex:none}
.variants{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.vwrap{position:relative}
.v{width:100%;min-height:54px;flex-direction:column;gap:1px;padding:4px;line-height:1.2;font-size:14px}
.v .kind{font-weight:700}
.v .price{font-size:12px;color:var(--muted);font-weight:500;font-variant-numeric:tabular-nums}
.v.on,.v.on:hover:not(:disabled){border-color:var(--primary);background:var(--primary-soft);box-shadow:inset 0 0 0 1px var(--primary)}
.v.on .kind{color:var(--primary)}
.v.on .price{color:var(--fg)}
.v .qty{position:absolute;top:-8px;right:-4px;background:var(--primary);color:#fff;border-radius:999px;font-size:12px;font-weight:700;min-width:24px;height:22px;display:inline-flex;align-items:center;justify-content:center;padding:0 6px;font-variant-numeric:tabular-nums}
/* 「1 つ減らす」は見た目 28px、押せる範囲は ::after で 44px に広げる */
.minus{position:absolute;left:-6px;top:-9px;min-height:0;width:28px;height:28px;padding:0;border-radius:999px;font-size:16px;line-height:1;background:var(--panel);border-color:#9aa1ab;color:var(--fg)}
.minus::after{content:"";position:absolute;inset:-8px}
@media (min-width:900px){
  .book{grid-template-columns:minmax(0,1fr) 400px;align-items:center;padding:10px 14px}
  .book .head img,.book .head .nocover{width:28px;max-width:28px}
  .v{min-height:48px}
}
/* 下の固定バー: 合計と、決済手段の 4 ボタン(押すとそのまま確定。選んでから確定、の 2 段階にしない) */
.bar{position:fixed;left:0;right:0;bottom:0;z-index:3;background:var(--panel);border-top:1px solid var(--line);padding:8px var(--gut) calc(8px + env(safe-area-inset-bottom))}
.bar-in{max-width:var(--adm-max);margin:0 auto;display:grid;gap:8px}
.total{display:flex;align-items:baseline;gap:10px;min-width:0}
.total .sum{font-size:24px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.2}
.total .count{color:var(--muted);font-size:12px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pay{display:grid;grid-template-columns:1fr 1fr .8fr .8fr;gap:6px}
.pay button{min-height:52px;padding:0 4px;font-size:15px}
@media (min-width:900px){
  body{padding-bottom:96px}
  .bar-in{grid-template-columns:minmax(0,1fr) 560px;align-items:center;gap:24px}
  .total .sum{font-size:28px}
  .total .count{font-size:13px}
}
/* 確定後のオーバーレイと未送信パネル。中央の 1 列 */
.overlay{position:fixed;inset:0;background:var(--bg);z-index:10;overflow:auto;padding:16px 16px calc(24px + env(safe-area-inset-bottom));display:grid;align-content:start;gap:12px;grid-template-columns:minmax(0,520px);justify-content:center}
.overlay[hidden]{display:none}
@media (min-width:900px){.overlay{padding-top:32px}}
.ov-head{display:grid;gap:2px}
#ov-meta{font-size:13px;color:var(--muted)}
#ov-total{font-size:30px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.2}
#ov-qr{max-width:300px}
#ov-note{font-size:14px}
.ov-code{text-align:center;font-family:var(--mono);font-size:20px;font-weight:700;letter-spacing:.06em;padding:10px;border:1px solid var(--line);border-radius:var(--radius);background:var(--panel);word-break:break-all}
.url{font-size:12px;word-break:break-all;color:var(--muted)}
.actions{display:grid;gap:8px;grid-template-columns:1fr 1fr}
.actions .wide{grid-column:1/-1;min-height:54px;font-size:17px}
.qp-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.qp-sec{display:grid;gap:0}
.qp-sec h2{font-size:13px;color:var(--muted);font-weight:600;padding:0 2px 6px}
.qlist{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius)}
.qlist>*{border-bottom:1px solid var(--line-soft)}
.qlist>*:last-child{border-bottom:0}
.qlist .none{padding:14px;font-size:13px;color:var(--muted)}
.qitem{padding:10px 12px;display:grid;gap:6px}
.qitem.failed{box-shadow:inset 3px 0 0 var(--danger)}
.qitem .q-top{display:flex;align-items:baseline;gap:8px;font-variant-numeric:tabular-nums}
.qitem .q-top b{font-size:16px}
.qitem ul{margin:0;padding-left:18px;font-size:13px}
.qitem .actions button{min-height:44px;font-size:14px}
a.sent{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:48px;padding:0 12px;color:var(--fg);text-decoration:none;font-variant-numeric:tabular-nums}
a.sent:hover{background:var(--hover)}
a.sent .go{font-size:13px;color:var(--primary);font-weight:600}
.toast{bottom:170px}
@media (min-width:900px){.toast{bottom:110px}}
`;

export function posPage(): Html {
  const body = html`
${adminTabs("pos", {
  extra: html`<div class="top">
  <label class="lbl" for="event">イベント</label>
  <select id="event"></select>
  <span class="sp"></span>
  <span id="net" class="off"></span>
  <button id="queue-btn" type="button" class="badge-btn quiet">履歴</button>
</div>`,
})}
<p class="pricenote" id="pricenote" hidden><span>価格は <b id="pn-event"></b> のもの</span><span id="pn-diff"></span><span id="pn-ticket" hidden></span><a id="pn-link" href="/admin/events">価格を直す</a></p>
<main id="grid" class="grid"><p class="empty">読み込み中…</p></main>
<footer class="bar">
  <div class="bar-in">
    <div class="total">
      <div class="sum" id="sum">¥0</div>
      <div class="count" id="count">商品をタップして数量を入れてください</div>
    </div>
    <div class="pay" role="group" aria-label="決済手段を押して確定">
      <button type="button" class="btn-primary" data-pay="cash" disabled>現金</button>
      <button type="button" class="btn-primary" data-pay="paypay" disabled>PayPay</button>
      <button type="button" data-pay="tbf_postpay" disabled>後払い</button>
      <button type="button" data-pay="other" disabled>その他</button>
    </div>
  </div>
</footer>
<div id="overlay" class="overlay" hidden>
  <div class="ov-head">
    <p id="ov-meta"></p>
    <h1 id="ov-total"></h1>
  </div>
  <div class="qr" id="ov-qr" hidden></div>
  <p id="ov-note"></p>
  <p id="ov-code" class="ov-code" hidden></p>
  <p class="url" id="ov-url" hidden></p>
  <div class="actions">
    <button id="ov-copy" type="button">URL をコピー</button>
    <button id="ov-void" type="button" class="btn-danger">取り消す</button>
    <button id="ov-next" type="button" class="btn-primary wide">次のお客さまへ</button>
  </div>
</div>
<div id="queue-panel" class="overlay" hidden>
  <div class="qp-head">
    <h1>履歴</h1>
    <button id="queue-close" type="button">閉じる</button>
  </div>
  <section class="qp-sec">
    <h2>未送信の購入</h2>
    <div id="queue-list" class="qlist"></div>
  </section>
  <p class="small muted">通信できないあいだに確定した購入です。回線が戻ると自動で送ります。</p>
  <div class="actions"><button id="queue-flush" type="button" class="btn-primary wide">いますぐ送る</button></div>
  <section class="qp-sec">
    <h2>送信済み(最近 10 件)</h2>
    <div id="sent-list" class="qlist"></div>
  </section>
</div>
<script src="/admin/pos.js" defer></script>`;
  return layout({
    title: "POS | 428lab books",
    body,
    head: html`<style>${raw(POS_CSS)}</style>
<link rel="manifest" href="/admin/manifest.webmanifest" crossorigin="use-credentials">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="428lab POS">`,
  });
}
