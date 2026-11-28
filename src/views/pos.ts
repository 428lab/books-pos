import { html, raw } from "hono/html";
import { type Html, layout } from "./layout";

const POS_CSS = `
/* POS(レジ)。会場のスマホで片手操作するのが主。PC 幅では商品を複数列に並べ、決済バーを横一列にまとめる。
 * id と class 名は src/client/pos.client.js が参照しているので変えない */
:root{--pos-max:1280px;--gut:max(16px,calc((100vw - var(--pos-max)) / 2))}
body{padding-bottom:176px;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif}
.top{position:sticky;top:0;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:10px var(--gut) 10px;display:flex;gap:8px;align-items:center;z-index:2;border-bottom:1px solid var(--line)}
.top h1{font-size:15px;flex:none;margin:0;display:flex;align-items:center;gap:6px;letter-spacing:.02em}
.top h1::before{content:"";width:12px;height:12px;border-radius:999px;background:var(--brand);box-shadow:8px 0 0 var(--accent);margin-right:8px}
.top .badge{min-height:44px;padding:0 12px;font-size:13px;border-radius:999px;border-color:var(--accent);color:var(--accent);flex:none}
.top .badge.warn{border-color:var(--danger);color:var(--danger);background:color-mix(in srgb,var(--danger) 10%,var(--card))}
.top .badge.quiet{border-color:var(--line);color:var(--muted)}
#net{flex:none;font-size:12px;font-weight:700;color:#fff;background:var(--danger);padding:4px 8px;border-radius:999px}
#net:not(.off){display:none}
.qitem.failed{border-color:var(--danger)}
.err{color:var(--danger)}
.sent{justify-content:space-between;width:100%;font-weight:500}
#queue-panel h2{margin-top:8px}
.top select{flex:1;min-width:0;font:inherit;font-size:15px;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);padding:0 10px}
@media (min-width:900px){.top select{flex:0 1 360px;margin-left:auto}}
@media (max-width:479px){.top h1 span{display:none}.top h1::before{margin-right:0}}
/* 価格がどのイベントのものかを示す 1 行。グリッドの先頭に置き、スクロールで流れてよい */
.pricenote{padding:10px var(--gut) 0;font-size:13px;color:var(--muted);display:flex;flex-wrap:wrap;gap:2px 10px;align-items:center}
.pricenote b{color:var(--fg)}
.pricenote a{font-weight:600}
.grid{padding:14px var(--gut);display:grid;gap:12px}
@media (min-width:640px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:1024px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}}
.grid .empty{grid-column:1/-1}
.grid .book{display:flex;flex-direction:column;justify-content:space-between;padding:12px}
.book .head{display:flex;gap:10px;align-items:center;margin-bottom:12px;min-width:0}
.book .head h2{font-size:15px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.book .head img,.book .head .nocover{width:40px;max-width:40px;padding:0;flex:none}
.variants{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.vwrap{position:relative}
.v{width:100%;min-height:60px;flex-direction:column;gap:2px;padding:4px;line-height:1.2;border-width:1.5px}
.v .kind{font-weight:700}
.v .price{font-size:13px;color:var(--muted);font-weight:500}
.v.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--card));box-shadow:inset 0 0 0 1px var(--accent)}
.v.on .price{color:var(--fg)}
.v .qty{position:absolute;top:-9px;right:-6px;background:var(--accent);color:var(--accent-fg);border-radius:999px;font-size:13px;font-weight:700;min-width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;padding:0 6px}
/* 「1 つ減らす」は見た目 32px、押せる範囲は ::after で 44px に広げる */
.minus{position:absolute;left:-8px;top:-10px;min-height:0;width:32px;height:32px;padding:0;border-radius:999px;font-size:18px;line-height:1;background:var(--card);border-color:var(--muted)}
.minus::after{content:"";position:absolute;inset:-6px}
.bar{position:fixed;left:0;right:0;bottom:0;z-index:3;background:var(--card);border-top:1px solid var(--line);box-shadow:0 -6px 20px rgba(0,0,0,.06);padding:10px var(--gut) calc(10px + env(safe-area-inset-bottom));display:grid;gap:10px}
.pay{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.pay button{min-height:44px;padding:0 4px;font-size:14px}
.pay button.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.total{display:flex;align-items:center;gap:12px}
.total .sum{font-size:24px;font-weight:800;flex:1;font-variant-numeric:tabular-nums}
.total .count{color:var(--muted);font-size:13px}
#confirm{min-width:128px;min-height:56px;font-size:18px}
@media (min-width:900px){
  body{padding-bottom:110px}
  .bar{grid-template-columns:minmax(0,520px) 1fr;align-items:center;gap:24px}
  .pay button{min-height:48px;font-size:15px}
  .total{justify-content:flex-end}
  .total .sum{flex:none;font-size:28px}
  #confirm{min-width:200px}
}
/* 確定後のオーバーレイ。PC では中央の 1 列にまとめる */
.overlay{position:fixed;inset:0;background:var(--bg);z-index:10;overflow:auto;padding:16px 16px calc(24px + env(safe-area-inset-bottom));display:grid;align-content:start;gap:14px;grid-template-columns:minmax(0,560px);justify-content:center}
.overlay[hidden]{display:none}
@media (min-width:900px){.overlay{padding-top:40px}}
#ov-total{font-size:32px;font-variant-numeric:tabular-nums}
#ov-qr{max-width:320px;box-shadow:0 0 0 1px var(--line)}
#ov-note{font-size:15px}
.ov-code{text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:22px;font-weight:700;letter-spacing:.06em;padding:12px;border:2px dashed var(--line);border-radius:12px;background:var(--card);word-break:break-all}
.url{font-size:12px;word-break:break-all}
.actions{display:grid;gap:10px;grid-template-columns:1fr 1fr}
.actions .wide{grid-column:1/-1;min-height:56px;font-size:18px}
.toast{position:fixed;left:16px;right:16px;bottom:190px;max-width:480px;margin:0 auto;background:var(--fg);color:var(--bg);padding:12px;border-radius:10px;text-align:center;z-index:20}
@media (min-width:900px){.toast{bottom:120px}}
.empty{padding:40px 16px;text-align:center}
`;

export function posPage(): Html {
  const body = html`
<header class="top">
  <h1><span>428lab POS</span></h1>
  <select id="event" aria-label="イベント"></select>
  <span id="net" class="off"></span>
  <button id="queue-btn" type="button" class="badge quiet">履歴</button>
  <details class="adm-menu" id="menu">
    <summary aria-label="メニュー"></summary>
    <div class="sheet" role="menu">
      <a id="menu-prices" href="/admin/events">このイベントの価格を直す</a>
      <hr>
      <a href="/admin/events">イベントと価格</a>
      <a href="/admin/report">集計</a>
      <a href="#" id="menu-history">履歴・未送信の購入</a>
    </div>
  </details>
</header>
<p class="pricenote" id="pricenote" hidden><span>価格は <b id="pn-event"></b> のもの</span><span id="pn-diff"></span><a id="pn-link" href="/admin/events">価格を直す</a></p>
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
  <p id="ov-code" class="ov-code" hidden></p>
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
  <p class="small"><a href="/admin/report">集計を見る</a> / <a href="/admin/events">イベントと価格</a></p>
</div>
<script src="/admin/pos.js" defer></script>`;
  return layout({
    title: "POS | 428lab books",
    body,
    head: html`<style>${raw(POS_CSS)}</style>
<link rel="manifest" href="/admin/manifest.webmanifest" crossorigin="use-credentials">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="428lab POS">`,
  });
}
