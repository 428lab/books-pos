import { html, raw } from "hono/html";
import { type Html, layout } from "./layout";

const POS_CSS = `
body{padding-bottom:168px}
.top{position:sticky;top:0;background:var(--bg);padding:12px 16px 8px;display:flex;gap:8px;align-items:center;z-index:2;border-bottom:1px solid var(--line)}
.top h1{font-size:16px;flex:none}
.top .badge{min-height:32px;padding:0 10px;font-size:13px;border-radius:999px;border-color:var(--accent);color:var(--accent);flex:none}
.top .badge.warn{border-color:var(--danger);color:var(--danger)}
.top .badge.quiet{border-color:var(--line);color:var(--muted)}
#net{flex:none;font-size:12px;color:var(--danger)}
#net:not(.off){display:none}
.qitem.failed{border-color:var(--danger)}
.err{color:var(--danger)}
.sent{justify-content:space-between;width:100%}
#queue-panel h2{margin-top:8px}
.top select{flex:1;min-width:0;font:inherit;min-height:40px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--fg);padding:0 8px}
.grid{padding:12px 16px;display:grid;gap:10px}
.book .head{display:flex;gap:10px;align-items:center;margin-bottom:8px}
.book .head img,.book .head .nocover{width:40px}
.variants{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.vwrap{position:relative}
.v{width:100%;min-height:56px;flex-direction:column;gap:0;padding:4px;line-height:1.2}
.v .kind{font-weight:600}
.v .price{font-size:13px;color:var(--muted)}
.v.on{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.v .qty{position:absolute;top:-8px;right:-6px;background:var(--accent);color:var(--accent-fg);border-radius:999px;font-size:13px;font-weight:700;min-width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;padding:0 6px}
.minus{position:absolute;left:-6px;top:-8px;min-height:0;width:28px;height:28px;padding:0;border-radius:999px;font-size:18px;line-height:1;background:var(--card)}
.bar{position:fixed;left:0;right:0;bottom:0;background:var(--card);border-top:1px solid var(--line);padding:10px 16px calc(10px + env(safe-area-inset-bottom));display:grid;gap:10px}
.pay{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.pay button{min-height:40px;padding:0 4px;font-size:14px}
.pay button.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.total{display:flex;align-items:center;gap:12px}
.total .sum{font-size:22px;font-weight:700;flex:1}
.total .count{color:var(--muted);font-size:13px}
#confirm{min-width:120px;min-height:52px;font-size:18px}
.overlay{position:fixed;inset:0;background:var(--bg);z-index:10;overflow:auto;padding:16px;display:grid;align-content:start;gap:14px}
.overlay[hidden]{display:none}
.url{font-size:12px;word-break:break-all}
.actions{display:grid;gap:10px;grid-template-columns:1fr 1fr}
.actions .wide{grid-column:1/-1;min-height:56px;font-size:18px}
.toast{position:fixed;left:16px;right:16px;bottom:180px;background:var(--fg);color:var(--bg);padding:12px;border-radius:10px;text-align:center;z-index:20}
.empty{padding:40px 16px;text-align:center}
`;

export function posPage(): Html {
  const body = html`
<header class="top">
  <h1>428lab POS</h1>
  <select id="event" aria-label="イベント"></select>
  <span id="net" class="off"></span>
  <button id="queue-btn" type="button" class="badge quiet">履歴</button>
</header>
<main id="grid" class="grid"><p class="empty muted">読み込み中…</p></main>
<footer class="bar">
  <div class="pay" role="radiogroup" aria-label="決済手段">
    <button type="button" data-pay="cash" class="on">現金</button>
    <button type="button" data-pay="paypay">PayPay</button>
    <button type="button" data-pay="tbf_postpay">後払い</button>
    <button type="button" data-pay="other">その他</button>
  </div>
  <div class="total">
    <div class="sum" id="sum">¥0</div>
    <div class="count" id="count"></div>
    <button id="confirm" class="btn-primary" disabled>確定</button>
  </div>
</footer>
<div id="overlay" class="overlay" hidden>
  <div>
    <p class="muted small" id="ov-meta"></p>
    <h1 id="ov-total" style="font-size:28px"></h1>
  </div>
  <div class="qr" id="ov-qr" hidden></div>
  <p id="ov-note"></p>
  <p class="url muted" id="ov-url" hidden></p>
  <div class="actions">
    <button id="ov-copy" type="button">URL をコピー</button>
    <button id="ov-void" type="button" class="btn-danger">取り消す</button>
    <button id="ov-next" type="button" class="btn-primary wide">次のお客さまへ</button>
  </div>
</div>
<div id="queue-panel" class="overlay" hidden>
  <div class="row" style="align-items:center;justify-content:space-between">
    <h1>未送信の購入</h1>
    <button id="queue-close" type="button">閉じる</button>
  </div>
  <p class="muted small">通信できないあいだに確定した購入です。回線が戻ると自動で送ります。</p>
  <div class="actions"><button id="queue-flush" type="button" class="btn-primary wide">いますぐ送る</button></div>
  <div id="queue-list" class="stack"></div>
  <h2>送信済み(最近 10 件)</h2>
  <div id="sent-list" class="stack"></div>
  <p class="small"><a href="/admin/report">集計を見る</a></p>
</div>
<script src="/admin/pos.js" defer></script>`;
  return layout({
    title: "POS | 428lab books",
    body,
    head: html`<style>${raw(POS_CSS)}</style>
<link rel="manifest" href="/admin/manifest.webmanifest">
<meta name="theme-color" content="#141414">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="428lab POS">`,
  });
}
