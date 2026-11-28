/**
 * イベントと価格の管理画面。
 * - 一覧 /admin/events: イベントの一覧(1 つのパネルに行で並べる)と「イベントを追加」。PC 幅(≥ 900px)では左に一覧、右にフォームの 2 列
 * - 価格表 /admin/events/:id: 本 × 3 種類(紙・電子・紙+電子)の価格。スマホでは本ごとのブロック(中に 3 つの入力を縦に)、
 *   PC 幅では 1 本 1 行の表にする。マークアップは 1 つの <table> で、幅ごとに CSS で組み替える
 * 初期表示はここで描き切る(JS が無くても表は見える)。保存・コピー・追加・編集・削除は src/client/events.client.js(/admin/events.js)が足す。
 * id・class・data-* はクライアントが参照しているので、変えるときは両方を直す。
 * データの形は src/lib/events.ts の EventSummary / EventPriceTable。
 */
import { html, raw } from "hono/html";
import { type EventPriceTable, type EventSummary, type Headline, KINDS, type PriceBookRow, type PriceCell } from "../lib/events";
import { adminTabs, type Html, layout, pageHead, yen } from "./layout";

const KIND_LABEL = { paper: "紙", ebook: "電子", set: "紙+電子" } as const;
const WEEKDAY = "日月火水木金土";

const EVENTS_CSS = `
/* イベントと価格。共通の業務系トーン(白いパネル + 罫線 + 青 1 色)に揃える */
code.id{font-size:12px;color:var(--muted);word-break:normal}
/* 「このイベントだけ」の印(events.client.js も span.chip.ov を作る) */
.chip{display:inline-flex;align-items:center;font-size:11px;font-weight:600;line-height:1;padding:3px 5px;border-radius:3px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.chip.ov{color:var(--primary);border-color:var(--primary-line);background:var(--primary-soft)}
/* 券の期限を過ぎたイベントの印(events.client.js も .bad を付け外しする) */
.chip.bad,.bad{color:var(--danger)}
.chip.bad{border-color:var(--danger);background:var(--danger-soft);font-weight:700}
.toast.plain{bottom:24px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
details.more>summary{cursor:pointer;min-height:36px;display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--link);list-style:none}
details.more>summary::-webkit-details-marker{display:none}
details.more>summary::before{content:"▸";font-size:11px;transition:transform .15s}
details.more[open]>summary::before{transform:rotate(90deg)}
.hint{font-size:12px;color:var(--muted)}

/* ---------- 一覧 ---------- */
.evs-cols{display:grid;gap:14px}
@media (min-width:900px){.evs-cols{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);align-items:start}#new-event{position:sticky;top:62px}}
.evlist{list-style:none;margin:0;padding:0}
.evlist li+li{border-top:1px solid var(--line-soft)}
a.ev{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:center;color:var(--fg);text-decoration:none;padding:10px 14px;min-height:44px}
a.ev:hover{background:var(--hover)}
a.ev.current{box-shadow:inset 3px 0 0 var(--ok)}
.ev>div{grid-column:1;min-width:0}
.ev .name{font-weight:600;line-height:1.4;display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px}
.ev .line{display:flex;flex-wrap:wrap;gap:0 12px;font-size:12px;color:var(--muted)}
.ev .line b{color:var(--fg);font-weight:600}
.ev .hl-book{color:var(--fg)}
.ev .go{grid-row:1/4;grid-column:2;color:var(--muted);font-size:18px;line-height:1}
#new-event .panel-b>button{justify-self:start}
@media (max-width:899px){#new-event .panel-b>button{justify-self:stretch}}

/* ---------- 価格表 ---------- */
#edit-form{padding:12px 14px;margin-top:4px;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);max-width:560px}
.btns{display:flex;flex-wrap:wrap;gap:8px}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--muted);list-style:none;margin:0;padding:0}
.legend li{display:inline-flex;align-items:center;gap:5px}
.legend .sw{width:20px;height:12px;border-radius:2px;border:1px solid var(--line);background:var(--panel)}
.legend .sw.ov{border-color:var(--primary);background:var(--primary-soft)}
.legend .sw.und{border-style:dashed;border-color:var(--muted)}
.legend .dot{width:7px;height:7px;border-radius:999px;background:var(--warn)}
.p-note{padding:8px 14px;font-size:12px;color:var(--muted);border-bottom:1px solid var(--line-soft)}

/* スマホ: 本ごとのブロック。tr をブロック、td を「種類 | 入力」の行にする */
.ptable{width:100%;border-collapse:collapse}
.ptable thead{display:none}
.ptable,.ptable tbody,.ptable tr,.ptable th,.ptable td{display:block}
.ptable tr{padding:10px 14px 12px;display:grid;gap:8px;border-bottom:1px solid var(--line-soft)}
.ptable tbody tr:last-child{border-bottom:0}
.ptable th{text-align:left;font-weight:400}
.bk{display:flex;gap:10px;align-items:center;min-width:0}
.bk img.cover,.bk .nocover{width:30px;padding:0}
.bk .t{min-width:0}
.bk .title{font-weight:600;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bk .sub{font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:0 8px;align-items:center}
.ci{display:grid;grid-template-columns:64px minmax(0,1fr);column-gap:10px;align-items:center}
.ci>label{font-weight:600;font-size:13px}
.ci .hint{grid-column:2;margin-top:3px;line-height:1.4;display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center}
.field{position:relative;display:flex;align-items:center;min-width:0}
.field .yen{position:absolute;left:10px;color:var(--muted);font-size:var(--ctl-fs);pointer-events:none}
.field input[type=text]{width:100%;padding:0 40px 0 26px;text-align:right;font-variant-numeric:tabular-nums}
.field .reset{position:absolute;right:1px;top:50%;transform:translateY(-50%);min-height:0;height:calc(var(--ctl-h) - 2px);width:38px;padding:0;border:0;background:transparent;color:var(--muted);font-size:16px;font-weight:400}
.field .reset:hover:not(:disabled){color:var(--fg);background:var(--soft)}
/* セルの状態: inherit(通常価格のまま) / override(このイベントだけの価格) / undecided(通常価格が未定) / none(品目なし) */
td[data-state=override] .field input{border-color:var(--primary);background:var(--primary-soft);font-weight:700}
td[data-state=undecided] .field input,td[data-state=none] .field input{border-style:dashed;border-color:#b5bcc6}
td.invalid .field input,td.invalid .field input:focus{border-color:var(--danger);background:var(--danger-soft);box-shadow:none}
td.invalid .hint{color:var(--danger);font-weight:600}
.hint .dirty{display:none;align-items:center;gap:4px;color:var(--warn);font-weight:700}
.hint .dirty::before{content:"";width:6px;height:6px;border-radius:999px;background:currentColor}
td.dirty .hint .dirty{display:inline-flex}
.vacant{font-size:12px;color:var(--muted)}

/* PC: 1 本 1 行の表 */
@media (min-width:900px){
  .ptable{display:table}
  .ptable thead{display:table-header-group}
  .ptable tbody{display:table-row-group}
  .ptable tr{display:table-row;padding:0;border:0}
  .ptable th,.ptable td{display:table-cell;padding:8px 12px;border-bottom:1px solid var(--line-soft);vertical-align:top}
  .ptable tbody tr:last-child>*{border-bottom:0}
  .ptable thead th{position:sticky;top:47px;z-index:1;background:var(--soft);font-size:12px;font-weight:600;color:var(--muted);padding:6px 12px;white-space:nowrap;border-bottom:1px solid var(--line)}
  .ptable thead th.k{width:23%}
  .ptable tbody tr:hover{background:var(--hover)}
  .bk img.cover,.bk .nocover{width:26px}
  .ci{display:block}
  .ci>label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  .ci .hint{margin-top:3px}
}

.sects{display:grid;gap:14px}
@media (min-width:900px){.sects{grid-template-columns:1fr 1fr;align-items:start}}
.sect .row{flex-wrap:wrap;align-items:flex-end;gap:8px}
.sect .row>.fld{flex:1 1 220px}
.sect.danger .panel-h h2{color:var(--danger)}

/* 下の固定バー(保存)。#status の class は events.client.js が丸ごと書き換える */
#status{flex:1;min-width:0;font-size:13px;line-height:1.35;color:var(--muted);display:flex;align-items:center;gap:6px}
#status.dirty{color:var(--warn);font-weight:600}
#status.dirty::before{content:"";flex:none;width:7px;height:7px;border-radius:999px;background:currentColor}
#status.bad{color:var(--danger);font-weight:600}
`;

function head(): Html {
  return html`<style>${raw(EVENTS_CSS)}</style>`;
}

/** 2026-11-23 → 2026/11/23(月)。year=false で年を省く */
function fmtDate(d: string, year = true): string {
  const [y, m, dd] = d.split("-").map(Number);
  const w = WEEKDAY[new Date(Date.UTC(y!, m! - 1, dd!)).getUTCDay()];
  return `${year ? `${y}/` : ""}${m}/${dd}(${w})`;
}

/** 開催日の表記。同日なら 1 つ、同じ年なら終了日の年を省く。日付が無ければ null */
export function dateRange(s: string | null, e: string | null): string | null {
  if (!s && !e) return null;
  if (s && (!e || e === s)) return e ? fmtDate(s) : `${fmtDate(s)} 〜`;
  if (!s) return `〜 ${fmtDate(e!)}`;
  return `${fmtDate(s)} 〜 ${fmtDate(e!, e!.slice(0, 4) !== s.slice(0, 4))}`;
}

function priceLabel(n: number): string {
  return n === 0 ? "無料" : yen(n);
}

function fmtNum(n: number | null): string {
  return n === null ? "" : n.toLocaleString("ja-JP");
}

/**
 * 券の期限の 1 行。events.client.js の ticketLine と同じ文言にしておく。
 * 期限を過ぎていると POS は電子版を含む購入を断るので、ここで赤く示す
 */
function ticketLine(e: { ticket_until: string | null; ticket_expired: boolean }, ttlDays: number): Html {
  if (!e.ticket_until) return html`<span id="ev-ticket" class="tnum">券は購入から ${ttlDays} 日</span>`;
  if (e.ticket_expired) return html`<span id="ev-ticket" class="tnum bad">券の期限 ${fmtDate(e.ticket_until)} を過ぎています</span>`;
  return html`<span id="ev-ticket" class="tnum">券は ${fmtDate(e.ticket_until)} まで</span>`;
}

/** 券の期限の欄の説明(追加フォームと編集フォームで同じ) */
function ticketHint(ttlDays: number): string {
  return `この日(日本時間)の終わりまでダウンロードをリクエストできます。空欄なら購入から ${ttlDays} 日。開催日より前にはできません。`;
}

/** 一覧のカードに添える、そのイベントの時点でいちばん新しかった本の価格(例: 未来を掴め 紙 ¥1,500 · 電子 ¥1,000) */
function headlineLine(h: Headline, eventId: string): Html {
  const hl = h.by_event[eventId];
  if (!hl) return html``;
  const p = hl.prices;
  // 売る種類(紙+電子 → 電子)の順。paper は売らないので出さない
  const parts = KINDS.filter((k) => p[k] !== null).map((k) => `${KIND_LABEL[k]} ${priceLabel(p[k]!)}`);
  return html`<div class="line hl tnum"><span class="hl-book">${hl.book.title}</span><span>${parts.length ? parts.join(" · ") : "価格未定"}</span></div>`;
}

// ---------- 一覧 ----------

function eventCard(e: EventSummary, h: Headline): Html {
  const range = dateRange(e.starts_on, e.ends_on);
  // 券の期限は入れたイベントだけに出す(通常のままなら書かない。行が長くなるだけで判断に効かない)
  const ticket = e.ticket_until
    ? e.ticket_expired
      ? html`<span class="bad">券の期限 ${fmtDate(e.ticket_until)} を過ぎています</span>`
      : html`<span>券は <b>${fmtDate(e.ticket_until)}</b> まで</span>`
    : "";
  return html`<li>
  <a class="ev${e.is_current ? " current" : ""}" href="/admin/events/${e.id}">
    <div class="name">${e.name}${e.is_current ? html`<span class="badge ok">開催中</span>` : ""}${e.ticket_expired ? html`<span class="chip bad">券の期限切れ</span>` : ""}</div>
    <div class="line tnum"><span>${range ?? "日付なし"}</span><span>通常と違う価格 <b>${e.overrides}</b> 件</span><span>購入 <b>${e.purchases}</b> 件</span>${ticket}</div>
    ${headlineLine(h, e.id)}
    <span class="go" aria-hidden="true">›</span>
  </a>
</li>`;
}

export function eventsPage(p: { events: EventSummary[]; today: string; headline: Headline; ttlDays: number }): Html {
  const body = html`
${adminTabs("events")}
<main class="adm-main" data-page="events">
  ${pageHead({
    title: "イベントと価格",
    sub: html`<span>入れていない品目は通常価格(本のマスタの価格)で売ります</span><span class="tnum">今日は ${fmtDate(p.today)}</span>`,
    actions: html`<a class="btn btn-primary" href="#new-event" id="ne-jump">イベントを追加</a>`,
  })}
  <div class="evs-cols">
    <section class="panel" aria-labelledby="list-h">
      <div class="panel-h"><h2 id="list-h">イベント一覧</h2><span class="aside">${p.events.length} 件</span></div>
      ${p.events.length === 0
        ? html`<p class="empty">まだイベントがありません。「イベントを追加」から追加してください。</p>`
        : html`<ul class="evlist">${p.events.map((e) => eventCard(e, p.headline))}</ul>`}
    </section>

    <form id="new-event" class="panel" novalidate aria-labelledby="new-h">
      <div class="panel-h"><h2 id="new-h">イベントを追加</h2></div>
      <div class="panel-b">
        <div class="fld">
          <label for="ne-name">名前</label>
          <input type="text" id="ne-name" name="name" required maxlength="80" autocomplete="off" placeholder="例: 技術書典22">
        </div>
        <div class="two">
          <div class="fld"><label for="ne-starts">開始日<span class="opt">任意</span></label><input type="date" id="ne-starts" name="starts_on"></div>
          <div class="fld"><label for="ne-ends">終了日<span class="opt">任意</span></label><input type="date" id="ne-ends" name="ends_on"></div>
        </div>
        <div class="fld">
          <label for="ne-until">券の期限<span class="opt">任意</span></label>
          <input type="date" id="ne-until" name="ticket_until" aria-describedby="ne-until-hint">
          <p id="ne-until-hint" class="hint">${ticketHint(p.ttlDays)}</p>
        </div>
        <div class="fld">
          <label for="ne-copy">価格</label>
          <select id="ne-copy" name="copy_from">
            <option value="">通常価格のまま(あとから直せます)</option>
            ${p.events.map((e) => html`<option value="${e.id}">${e.name} と同じにする(通常と違う価格 ${e.overrides} 件)</option>`)}
          </select>
        </div>
        <details class="more">
          <summary>ID を指定する</summary>
          <div class="fld">
            <label for="ne-id">ID<span class="opt">任意</span></label>
            <input type="text" id="ne-id" name="id" maxlength="41" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例: tbf22" pattern="[a-z0-9][a-z0-9\\-]{0,40}" aria-describedby="ne-id-hint">
            <p id="ne-id-hint" class="hint">空欄なら ev-xxxxxx が自動で付きます。小文字の英数字とハイフン、41 文字まで。あとから変えられません。</p>
          </div>
        </details>
        <p id="ne-err" class="err" role="alert" aria-live="assertive"></p>
        <button class="btn-primary" type="submit" id="ne-submit">追加して価格表を開く</button>
      </div>
    </form>
  </div>
</main>
<script src="/admin/events.js" defer></script>`;
  return layout({ title: "イベントと価格 | 428lab books", body, head: head() });
}

// ---------- 価格表 ----------

type CellState = "inherit" | "override" | "undecided" | "none";

function cellState(c: PriceCell): CellState {
  if (c.price_jpy !== null) return "override";
  if (c.variant_id === null) return "none";
  if (c.default_price_jpy === null) return "undecided";
  return "inherit";
}

/** セルの下の一言。events.client.js の hintText と同じ文言にしておく */
function hintText(c: PriceCell): string {
  switch (cellState(c)) {
    case "override":
      return c.default_price_jpy === null ? "通常は未定" : `通常 ${priceLabel(c.default_price_jpy)}`;
    case "inherit":
      return `通常価格 ${priceLabel(c.default_price_jpy!)} で売る`;
    case "undecided":
      return "未定 · POS で選べません";
    case "none":
      return "品目なし · 入れると作られます";
  }
}

function priceCell(b: PriceBookRow, c: PriceCell): Html {
  const id = `p-${b.id}-${c.kind}`;
  const st = cellState(c);
  const def = c.default_price_jpy;
  return html`<td data-kind="${c.kind}" data-state="${st}" data-default="${def ?? ""}" data-variant="${c.variant_id ? "1" : "0"}">
  <div class="ci">
    <label for="${id}"><span class="vh">${b.title} の</span>${KIND_LABEL[c.kind]}</label>
    <div class="field">
      <span class="yen" aria-hidden="true">¥</span>
      <input type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" id="${id}" data-book="${b.id}" data-kind="${c.kind}"
        data-saved="${c.price_jpy ?? ""}" value="${fmtNum(c.price_jpy)}" placeholder="${def === null ? "未定" : fmtNum(def)}" aria-describedby="${id}-h">
      <button type="button" class="reset" data-reset="${id}" aria-label="${b.title} の${KIND_LABEL[c.kind]}を通常価格に戻す" title="通常価格に戻す"${st === "override" ? "" : html` hidden`}>×</button>
    </div>
    <p class="hint" id="${id}-h"><span class="dirty">未保存</span><span class="ht">${hintText(c)}</span>${st === "override" ? html`<span class="chip ov">このイベントだけ</span>` : ""}</p>
  </div>
</td>`;
}

function bookRow(b: PriceBookRow): Html {
  return html`<tr data-book-row="${b.id}">
  <th scope="row">
    <div class="bk">
      ${b.cover_url ? html`<img class="cover" src="${b.cover_url}" alt="" loading="lazy">` : html`<div class="nocover" aria-hidden="true"></div>`}
      <div class="t">
        <div class="title">${b.title}</div>
        ${b.event_label || b.subtitle
          ? html`<div class="sub">${b.event_label ? html`<span>${b.event_label}</span>` : ""}${b.subtitle ? html`<span>${b.subtitle}</span>` : ""}</div>`
          : ""}
      </div>
    </div>
  </th>
  ${b.cells.map((c) => priceCell(b, c))}
</tr>`;
}

export function eventPricesPage(t: EventPriceTable, ttlDays: number): Html {
  const e = t.event;
  const range = dateRange(e.starts_on, e.ends_on);
  const body = html`
${adminTabs("events", { posEvent: e.id })}
<main class="adm-main has-bar" data-page="prices" data-event="${e.id}" data-has-purchases="${e.has_purchases ? 1 : 0}" data-ttl-days="${ttlDays}">
  ${pageHead({
    back: { href: "/admin/events", label: "イベント一覧" },
    title: html`<span id="ev-name">${e.name}</span><span class="badge ok" id="ev-now"${e.is_current ? "" : html` hidden`}>開催中</span>`,
    sub: html`<span id="ev-date" class="tnum">${range ?? "日付なし"}</span>${ticketLine(e, ttlDays)}<span>通常と違う価格 <b id="ev-overrides">${e.overrides}</b> 件</span><span>購入 <b>${e.purchases}</b> 件</span><code class="id">ID ${e.id}</code>`,
  })}
  <details class="more" id="edit-event"${e.ticket_expired ? " open" : ""}>
    <summary>名前・日付・券の期限を直す</summary>
    <form id="edit-form" class="stack" novalidate>
      <div class="fld"><label for="ed-name">名前</label><input type="text" id="ed-name" name="name" required maxlength="80" autocomplete="off" value="${e.name}"></div>
      <div class="two">
        <div class="fld"><label for="ed-starts">開始日<span class="opt">任意</span></label><input type="date" id="ed-starts" name="starts_on" value="${e.starts_on ?? ""}"></div>
        <div class="fld"><label for="ed-ends">終了日<span class="opt">任意</span></label><input type="date" id="ed-ends" name="ends_on" value="${e.ends_on ?? ""}"></div>
      </div>
      <p class="hint">日付を空にすると消えます。今日が開始日と終了日の間なら「開催中」になり、POS を開いたときに最初に選ばれます。</p>
      <div class="fld">
        <label for="ed-until">券の期限<span class="opt">任意</span></label>
        <input type="date" id="ed-until" name="ticket_until" value="${e.ticket_until ?? ""}" aria-describedby="ed-until-hint">
        <p id="ed-until-hint" class="hint">${ticketHint(ttlDays)}${e.ticket_expired ? " 期限を過ぎているので、いまこのイベントでは電子版を含む購入を記録できません。" : ""}</p>
      </div>
      <p id="ed-err" class="err" role="alert" aria-live="assertive"></p>
      <div class="btns"><button type="submit" class="btn-primary" id="ed-submit">保存</button><button type="button" id="ed-cancel">やめる</button></div>
    </form>
  </details>

  <section class="panel" aria-labelledby="prices-h">
    <div class="panel-h">
      <h2 id="prices-h">このイベントの価格</h2>
      <ul class="legend" aria-label="欄の見方">
        <li><span class="sw" aria-hidden="true"></span>通常価格のまま</li>
        <li><span class="sw ov" aria-hidden="true"></span>このイベントだけの価格</li>
        <li><span class="sw und" aria-hidden="true"></span>未定・品目なし(POS で選べない)</li>
        <li><span class="dot" aria-hidden="true"></span>未保存</li>
      </ul>
    </div>
    <p class="p-note">空欄は通常価格(薄い数字)で売ります。金額を入れた欄だけこのイベントの価格になります。0 は無料。「品目なし」の欄に入れて保存すると品目が作られます。${e.ends_on ?? e.starts_on ? " このイベントの最終日より後に出た本は並びません(レジと売上入力にも出ません)。" : ""}</p>
    ${t.books.length === 0
      ? html`<p class="empty">本がありません。</p>`
      : html`<table class="ptable" id="ptable">
      <thead><tr><th scope="col">本</th>${KINDS.map((k) => html`<th scope="col" class="k">${KIND_LABEL[k]}</th>`)}</tr></thead>
      <tbody>${t.books.map(bookRow)}</tbody>
    </table>`}
  </section>

  <div class="sects">
    <section class="panel sect" aria-labelledby="copy-h">
      <div class="panel-h"><h2 id="copy-h">別のイベントからコピー</h2></div>
      <div class="panel-b">
        <p class="hint">選んだイベントと同じ価格にします。いま入っている「このイベントだけ」の価格は消えます。</p>
        ${t.other_events.length === 0
          ? html`<p class="vacant">コピー元にできるイベントがありません。</p>`
          : html`<div class="row">
          <div class="fld"><label for="copy-from">コピー元</label>
            <select id="copy-from">${t.other_events.map((o) => html`<option value="${o.id}" data-name="${o.name}">${o.name}(通常と違う価格 ${o.overrides} 件)</option>`)}</select>
          </div>
          <button type="button" id="copy-run">コピーする</button>
        </div>`}
        <p id="copy-err" class="err" role="alert"></p>
      </div>
    </section>

    <section class="panel sect danger" aria-labelledby="del-h">
      <div class="panel-h"><h2 id="del-h">このイベントを削除</h2></div>
      <div class="panel-b">
        ${e.has_purchases
          ? html`<p class="hint" id="del-why">購入の記録(取り消し済みを含む)があるので消せません。集計と購入の履歴がこのイベントを参照しています。</p>`
          : html`<p class="hint" id="del-why">イベントと、このイベントの価格を消します。元に戻せません。</p>`}
        <div><button type="button" class="btn-danger" id="del-run" aria-describedby="del-why"${e.has_purchases ? html` disabled` : ""}>このイベントを削除</button></div>
        <p id="del-err" class="err" role="alert"></p>
      </div>
    </section>
  </div>
</main>

<div class="adm-bar bar" role="region" aria-label="保存">
  <div class="adm-bar-in">
    <p id="status" role="status" aria-live="polite">変更はありません</p>
    <button type="button" id="revert" hidden>元に戻す</button>
    <button type="button" id="save" class="btn-primary" disabled>保存</button>
  </div>
</div>
<script src="/admin/events.js" defer></script>`;
  return layout({ title: `${e.name} の価格 | 428lab books`, body, head: head() });
}
