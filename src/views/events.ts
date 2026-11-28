/**
 * イベントと価格の管理画面。
 * - 一覧 /admin/events: イベントのカードと「イベントを追加」。PC 幅(≥ 900px)では左に一覧、右にフォームの 2 列
 * - 価格表 /admin/events/:id: 本 × 3 種類(紙・電子・紙+電子)の価格。スマホでは本ごとのカード(中に 3 つの入力を縦に)、
 *   PC 幅では 1 本 1 行の表にする。マークアップは 1 つの <table> で、幅ごとに CSS で組み替える
 * 初期表示はここで描き切る(JS が無くても表は見える)。保存・コピー・追加・編集・削除は src/client/events.client.js(/admin/events.js)が足す。
 * id・class・data-* はクライアントが参照しているので、変えるときは両方を直す。
 * データの形は src/lib/events.ts の EventSummary / EventPriceTable。
 */
import { html, raw } from "hono/html";
import type { EventPriceTable, EventSummary, Headline, PriceBookRow, PriceCell } from "../lib/events";
import { adminNav, type Html, layout, yen } from "./layout";

const KIND_LABEL = { paper: "紙", ebook: "電子", set: "紙+電子" } as const;
const WEEKDAY = "日月火水木金土";

const EVENTS_CSS = `
/* イベントと価格。トーンは POS(生成り地・青のアクセント・角丸 14px)に合わせる */
:root{--gut:16px}
.ev-wrap.wrap{padding-bottom:40px}
.lead{color:var(--muted);font-size:14px}
.num,.tnum{font-variant-numeric:tabular-nums}
.err{color:var(--danger);font-size:14px;font-weight:600}
.err:empty{display:none}
code.id{font-size:12px;color:var(--muted);word-break:normal}
.chip.now{background:color-mix(in srgb,var(--ok) 15%,var(--card));color:var(--ok)}
.chip.now::before{content:"";width:7px;height:7px;border-radius:999px;background:currentColor}
.chip.ov{background:color-mix(in srgb,var(--accent) 12%,var(--card));color:var(--accent)}
.toast{position:fixed;left:16px;right:16px;bottom:96px;max-width:480px;margin:0 auto;background:var(--fg);color:var(--bg);padding:12px;border-radius:10px;text-align:center;z-index:20}
.toast.plain{bottom:24px}

/* 入力欄(BASE_CSS は text と email だけなので date と select をここで揃える) */
.fld{display:grid;gap:4px;min-width:0}
.fld>label,.fld>.lbl{font-size:14px;font-weight:700}
.fld .opt{font-weight:400;color:var(--muted);font-size:12px;margin-left:4px}
.fld input,.fld select{width:100%}
input[type=date],select{font:inherit;font-size:16px;min-height:48px;border-radius:var(--btn-radius);border:1.5px solid var(--line);background:var(--card);color:var(--fg);padding:0 12px;min-width:0}
input[type=date]{appearance:none;-webkit-appearance:none;display:flex;align-items:center}
input[type=date]:focus,select:focus{border-color:var(--accent);outline:none;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 30%,transparent)}
input[aria-invalid=true]{border-color:var(--danger)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
details.more>summary{cursor:pointer;min-height:44px;display:flex;align-items:center;gap:6px;font-size:14px;color:var(--link);list-style:none}
details.more>summary::-webkit-details-marker{display:none}
details.more>summary::before{content:"▸";font-size:12px;transition:transform .15s}
details.more[open]>summary::before{transform:rotate(90deg)}
details.more>summary:focus-visible{outline:3px solid var(--focus);outline-offset:2px;border-radius:6px}

/* ---------- 一覧 ---------- */
.evlist{list-style:none;margin:0;padding:0;display:grid;gap:10px}
a.ev{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:center;color:var(--fg);text-decoration:none;padding:14px 14px 14px 16px;min-height:44px;transition:border-color .15s}
a.ev:hover{border-color:var(--muted)}
a.ev.current{border-color:color-mix(in srgb,var(--ok) 55%,var(--line));box-shadow:inset 4px 0 0 var(--ok)}
.ev .name{font-weight:700;font-size:16px;line-height:1.4;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}
.ev .date{font-size:14px;color:var(--muted)}
.ev .stats{display:flex;flex-wrap:wrap;gap:2px 14px;font-size:13px;color:var(--muted)}
.ev .stats b{color:var(--fg);font-size:14px}
.ev .hl{font-size:13px;color:var(--muted);display:flex;flex-wrap:wrap;gap:2px 8px}
.ev .hl .hl-book{color:var(--fg);font-weight:600}
.ev .go{grid-row:1/5;grid-column:2;color:var(--muted);font-size:22px;line-height:1}
.ev>div{grid-column:1}
.empty{padding:28px 16px;text-align:center;color:var(--muted)}
#new-event h2{font-size:17px}
#new-event .hint{font-size:12px;color:var(--muted)}
@media (min-width:900px){
  .evs-page.wrap{max-width:1040px;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);align-items:start;column-gap:24px;padding:24px 32px 48px}
  .evs-page>header{grid-column:1/-1}
  #new-event{position:sticky;top:16px}
}

/* ---------- 価格表 ---------- */
.evp.wrap{padding-bottom:112px}
.evh h1{font-size:22px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}
.evh .meta{display:flex;flex-wrap:wrap;gap:2px 14px;font-size:14px;color:var(--muted);align-items:center}
.evh .meta b{color:var(--fg)}
#edit-event{margin-top:4px}
#edit-form{padding-top:8px}
.btns{display:flex;flex-wrap:wrap;gap:8px}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--muted);list-style:none;margin:0;padding:0}
.legend li{display:inline-flex;align-items:center;gap:6px}
.legend .sw{width:26px;height:16px;border-radius:5px;border:1.5px solid var(--line);background:var(--card)}
.legend .sw.ov{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,var(--card))}
.legend .sw.und{border-style:dashed;border-color:var(--muted)}
.legend .dot{width:8px;height:8px;border-radius:999px;background:var(--warn)}

/* スマホ: 本ごとのカード。tr をカード、td を「種類 | 入力」の行にする */
.ptable{width:100%;border-collapse:separate;border-spacing:0}
.ptable thead{display:none}
.ptable,.ptable tbody,.ptable tr,.ptable th,.ptable td{display:block}
.ptable tbody{display:grid;gap:12px}
.ptable tr{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:12px 14px 14px;display:grid;gap:10px}
.ptable th{text-align:left;font-weight:400}
.bk{display:flex;gap:10px;align-items:center;min-width:0}
.bk img.cover,.bk .nocover{width:40px;padding:0}
.bk .t{min-width:0}
.bk .title{font-weight:700;font-size:15px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bk .sub{font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center;margin-top:2px}
.bk .chip{font-size:11px;padding:3px 7px}
.ci{display:grid;grid-template-columns:64px minmax(0,1fr);column-gap:10px;align-items:center}
.ci>label{font-weight:700;font-size:14px}
.ci .hint{grid-column:2;font-size:12px;color:var(--muted);margin-top:3px;line-height:1.45;display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center}
.field{position:relative;display:flex;align-items:center;min-width:0}
.field .yen{position:absolute;left:12px;color:var(--muted);font-size:15px;pointer-events:none}
.field input[type=text]{width:100%;padding:0 46px 0 30px;text-align:right;font-variant-numeric:tabular-nums;font-size:17px}
.field .reset{position:absolute;right:2px;top:50%;transform:translateY(-50%);min-height:44px;width:44px;padding:0;border:0;background:transparent;color:var(--muted);font-size:20px;font-weight:400;border-radius:8px}
.field .reset:hover:not(:disabled){color:var(--fg);background:var(--soft)}
/* セルの状態: inherit(通常価格のまま) / override(このイベントだけの価格) / undecided(通常価格が未定) / none(品目なし) */
td[data-state=override] .field input{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 6%,var(--card));font-weight:700}
td[data-state=undecided] .field input,td[data-state=none] .field input{border-style:dashed;border-color:color-mix(in srgb,var(--muted) 60%,var(--line))}
td.invalid .field input,td.invalid .field input:focus{border-color:var(--danger);box-shadow:0 0 0 3px color-mix(in srgb,var(--danger) 25%,transparent)}
td.invalid .hint{color:var(--danger);font-weight:600}
.hint .dirty{display:none;align-items:center;gap:4px;color:var(--warn);font-weight:700}
.hint .dirty::before{content:"";width:7px;height:7px;border-radius:999px;background:currentColor}
td.dirty .hint .dirty{display:inline-flex}
.vacant{font-size:12px;color:var(--muted)}

/* PC: 1 本 1 行の表 */
@media (min-width:900px){
  .evp.wrap{max-width:1040px;padding:24px 32px 120px}
  .ptable{display:table;background:var(--card);border:1px solid var(--line);border-radius:var(--radius);overflow:clip}
  .ptable thead{display:table-header-group}
  .ptable tbody{display:table-row-group}
  .ptable tr{display:table-row;padding:0;border:0;border-radius:0;background:none}
  .ptable th,.ptable td{display:table-cell;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}
  .ptable tbody tr:last-child>*{border-bottom:0}
  .ptable thead th{position:sticky;top:0;z-index:1;background:var(--soft);font-size:12px;font-weight:700;color:var(--muted);padding:8px 12px;white-space:nowrap}
  .ptable thead th.k{width:23%}
  .ptable tbody tr:hover{background:color-mix(in srgb,var(--soft) 50%,transparent)}
  .bk img.cover,.bk .nocover{width:36px}
  .ci{display:block}
  .ci>label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  .ci .hint{margin-top:4px}
}

.sect h2{font-size:16px}
.sect .row{flex-wrap:wrap;align-items:flex-end}
.sect .row>.fld{flex:1 1 220px}
.danger{border-color:color-mix(in srgb,var(--danger) 35%,var(--line))}
.danger h2{color:var(--danger)}
@media (min-width:900px){.sects{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:start}}

/* 下部の固定バー(保存) */
.bar{position:fixed;left:0;right:0;bottom:0;z-index:3;background:var(--card);border-top:1px solid var(--line);box-shadow:0 -6px 20px rgba(0,0,0,.06);padding:10px var(--gut) calc(10px + env(safe-area-inset-bottom))}
.bar-in{max-width:1040px;margin:0 auto;display:flex;gap:8px;align-items:center}
#status{flex:1;min-width:0;font-size:13px;line-height:1.4;color:var(--muted);display:flex;align-items:center;gap:6px}
#status.dirty{color:var(--warn);font-weight:700}
#status.dirty::before{content:"";flex:none;width:8px;height:8px;border-radius:999px;background:currentColor}
#status.bad{color:var(--danger);font-weight:700}
#save{min-width:112px;min-height:48px}
#revert{min-height:48px;padding:0 12px;font-size:14px}
@media (min-width:900px){.bar{padding-left:32px;padding-right:32px}#status{font-size:14px}#save{min-width:160px}}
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

/** 一覧のカードに添える、いちばん新しい本のそのイベントでの価格(例: 未来を掴め 紙 ¥1,500 · 電子 ¥1,000) */
function headlineLine(h: Headline, eventId: string): Html {
  if (!h.book) return html``;
  const p = h.by_event[eventId] ?? h.defaults;
  const parts = (Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).filter((k) => p[k] !== null).map((k) => `${KIND_LABEL[k]} ${priceLabel(p[k]!)}`);
  return html`<div class="hl tnum"><span class="hl-book">${h.book.title}</span><span>${parts.length ? parts.join(" · ") : "価格未定"}</span></div>`;
}

// ---------- 一覧 ----------

function eventCard(e: EventSummary, h: Headline): Html {
  const range = dateRange(e.starts_on, e.ends_on);
  return html`<li>
  <a class="card ev${e.is_current ? " current" : ""}" href="/admin/events/${e.id}">
    <div class="name">${e.name}${e.is_current ? html`<span class="chip now">開催中</span>` : ""}</div>
    <div class="date tnum">${range ?? "日付なし"}</div>
    ${headlineLine(h, e.id)}
    <div class="stats tnum"><span>通常と違う価格 <b>${e.overrides}</b> 件</span><span>購入 <b>${e.purchases}</b> 件</span></div>
    <span class="go" aria-hidden="true">›</span>
  </a>
</li>`;
}

export function eventsPage(p: { events: EventSummary[]; today: string; headline: Headline }): Html {
  const body = html`
<div class="wrap stack ev-wrap evs-page" data-page="events">
  <header class="stack" style="gap:4px">
    ${adminNav("events")}
    <h1>イベントと価格</h1>
    <p class="lead">イベントを選んで、そのイベントだけの価格を入れられます。入れていない品目は通常価格(本のマスタの価格)で売ります。<span class="tnum">今日は ${fmtDate(p.today)}</span></p>
  </header>

  <section class="stack" aria-labelledby="list-h">
    <h2 id="list-h" class="vh">イベント一覧</h2>
    ${p.events.length === 0
      ? html`<p class="card empty">まだイベントがありません。右(スマホでは下)のフォームから追加してください。</p>`
      : html`<ul class="evlist">${p.events.map((e) => eventCard(e, p.headline))}</ul>`}
  </section>

  <form id="new-event" class="card stack" novalidate aria-labelledby="new-h">
    <h2 id="new-h">イベントを追加</h2>
    <div class="fld">
      <label for="ne-name">名前</label>
      <input type="text" id="ne-name" name="name" required maxlength="80" autocomplete="off" placeholder="例: 技術書典22">
    </div>
    <div class="two">
      <div class="fld"><label for="ne-starts">開始日<span class="opt">任意</span></label><input type="date" id="ne-starts" name="starts_on"></div>
      <div class="fld"><label for="ne-ends">終了日<span class="opt">任意</span></label><input type="date" id="ne-ends" name="ends_on"></div>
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
  </form>
</div>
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
          ? html`<div class="sub">${b.event_label ? html`<span class="chip">${b.event_label}</span>` : ""}${b.subtitle ? html`<span>${b.subtitle}</span>` : ""}</div>`
          : ""}
      </div>
    </div>
  </th>
  ${b.cells.map((c) => priceCell(b, c))}
</tr>`;
}

export function eventPricesPage(t: EventPriceTable): Html {
  const e = t.event;
  const range = dateRange(e.starts_on, e.ends_on);
  const body = html`
<div class="wrap stack ev-wrap evp" data-page="prices" data-event="${e.id}" data-has-purchases="${e.has_purchases ? 1 : 0}">
  <header class="evh stack" style="gap:6px">
    ${adminNav("events", { back: { href: "/admin/events", label: "イベント一覧" }, posEvent: e.id })}
    <h1><span id="ev-name">${e.name}</span><span class="chip now" id="ev-now"${e.is_current ? "" : html` hidden`}>開催中</span></h1>
    <div class="meta tnum">
      <span id="ev-date">${range ?? "日付なし"}</span>
      <span>通常と違う価格 <b id="ev-overrides">${e.overrides}</b> 件</span>
      <span>購入 <b>${e.purchases}</b> 件</span>
      <code class="id">ID ${e.id}</code>
    </div>
    <details class="more" id="edit-event">
      <summary>名前と日付を直す</summary>
      <form id="edit-form" class="stack" novalidate>
        <div class="fld"><label for="ed-name">名前</label><input type="text" id="ed-name" name="name" required maxlength="80" autocomplete="off" value="${e.name}"></div>
        <div class="two">
          <div class="fld"><label for="ed-starts">開始日<span class="opt">任意</span></label><input type="date" id="ed-starts" name="starts_on" value="${e.starts_on ?? ""}"></div>
          <div class="fld"><label for="ed-ends">終了日<span class="opt">任意</span></label><input type="date" id="ed-ends" name="ends_on" value="${e.ends_on ?? ""}"></div>
        </div>
        <p class="small muted">日付を空にすると消えます。開始日と終了日の両方が入っていて今日がその間なら「開催中」になり、POS を開いたときに最初に選ばれます。</p>
        <p id="ed-err" class="err" role="alert" aria-live="assertive"></p>
        <div class="btns"><button type="submit" class="btn-primary" id="ed-submit">名前と日付を保存</button><button type="button" id="ed-cancel">やめる</button></div>
      </form>
    </details>
  </header>

  <section class="stack" aria-labelledby="prices-h">
    <h2 id="prices-h">このイベントの価格</h2>
    <p class="small muted">空欄の品目は通常価格で売ります(薄い数字が通常価格)。金額を入れた欄だけ、このイベントの価格になります。0 は無料。「品目なし」の欄に入れて保存すると、その品目が作られます(通常価格は未定のまま)。</p>
    <ul class="legend" aria-label="欄の見方">
      <li><span class="sw" aria-hidden="true"></span>通常価格のまま</li>
      <li><span class="sw ov" aria-hidden="true"></span>このイベントだけの価格</li>
      <li><span class="sw und" aria-hidden="true"></span>未定・品目なし(POS で選べない)</li>
      <li><span class="dot" aria-hidden="true"></span>未保存</li>
    </ul>
    ${t.books.length === 0
      ? html`<p class="card empty">本がありません。</p>`
      : html`<table class="ptable" id="ptable">
      <thead><tr><th scope="col">本</th>${(["paper", "ebook", "set"] as const).map((k) => html`<th scope="col" class="k">${KIND_LABEL[k]}</th>`)}</tr></thead>
      <tbody>${t.books.map(bookRow)}</tbody>
    </table>`}
  </section>

  <div class="sects">
    <section class="card stack sect" aria-labelledby="copy-h">
      <h2 id="copy-h">別のイベントからコピー</h2>
      <p class="small muted">選んだイベントと同じ価格にします。いま入っている「このイベントだけ」の価格は消えます。</p>
      ${t.other_events.length === 0
        ? html`<p class="vacant">コピー元にできるイベントがありません。</p>`
        : html`<div class="row">
        <div class="fld"><label for="copy-from">コピー元</label>
          <select id="copy-from">${t.other_events.map((o) => html`<option value="${o.id}" data-name="${o.name}">${o.name}(通常と違う価格 ${o.overrides} 件)</option>`)}</select>
        </div>
        <button type="button" id="copy-run">コピーする</button>
      </div>`}
      <p id="copy-err" class="err" role="alert"></p>
    </section>

    <section class="card stack sect danger" aria-labelledby="del-h">
      <h2 id="del-h">このイベントを削除</h2>
      ${e.has_purchases
        ? html`<p class="small muted" id="del-why">購入の記録(取り消し済みを含む)があるので消せません。集計と購入の履歴がこのイベントを参照しています。</p>`
        : html`<p class="small muted" id="del-why">イベントと、このイベントの価格を消します。元に戻せません。</p>`}
      <div><button type="button" class="btn-danger" id="del-run" aria-describedby="del-why"${e.has_purchases ? html` disabled` : ""}>このイベントを削除</button></div>
      <p id="del-err" class="err" role="alert"></p>
    </section>
  </div>
</div>

<div class="bar" role="region" aria-label="保存">
  <div class="bar-in">
    <p id="status" role="status" aria-live="polite">変更はありません</p>
    <button type="button" id="revert" hidden>元に戻す</button>
    <button type="button" id="save" class="btn-primary" disabled>保存</button>
  </div>
</div>
<script src="/admin/events.js" defer></script>`;
  return layout({ title: `${e.name} の価格 | 428lab books`, body, head: head() });
}
