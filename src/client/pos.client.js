/* 428lab POS のクライアント。/admin/pos.js として配信される。
 * - 商品グリッド → 決済手段のボタンを押すとそのまま確定 → QR(選んでから確定、の 2 段階にしない)
 * - オフラインキュー: 確定内容はまず IndexedDB に積み、送れたら消す。client_id でサーバー側が重複を弾く
 * - 商品一覧は localStorage にも控え、通信できないときはそれを使う
 * - 価格はイベントごとに違うことがある。品目の event_prices {イベント ID: 価格} に選択中のイベントがあればそれ、無ければ price_jpy(既定)
 */
(function () {
  'use strict';
  var KIND = { paper: '紙', ebook: '電子', set: '紙+電子' };
  var PAY = { cash: '現金', paypay: 'PayPay', tbf_postpay: '後払い', other: 'その他' };
  var CATALOG_KEY = 'books-pos:catalog';
  var SENT_KEY = 'books-pos:sent';
  var SEND_TIMEOUT_MS = 10000;
  var state = { catalog: null, cart: new Map(), payment: 'cash', eventId: null, busy: false, last: null, flushing: false, queue: [] };
  var $ = function (s) { return document.querySelector(s); };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function yen(n) { return '¥' + Number(n).toLocaleString('ja-JP'); }
  function timeJa(ms) { return new Date(ms).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }); }
  /** 2026-12-31 → 2026/12/31 */
  function dayJa(d) { return d.replace(/-/g, '/'); }
  /** 日本時間の今日(YYYY-MM-DD)。券の期限を過ぎているかの判定に使う */
  function todayJst() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }); }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  // ---------- IndexedDB(未送信キュー) ----------
  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('books-pos', 1);
      req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains('queue')) req.result.createObjectStore('queue', { keyPath: 'client_id' }); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function store(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction('queue', mode);
        var r = fn(t.objectStore('queue'));
        t.oncomplete = function () { db.close(); resolve(r ? r.result : undefined); };
        t.onerror = function () { db.close(); reject(t.error); };
        t.onabort = function () { db.close(); reject(t.error); };
      });
    });
  }
  function queueAll() { return store('readonly', function (s) { return s.getAll(); }).then(function (r) { return r || []; }); }
  function queuePut(item) { return store('readwrite', function (s) { return s.put(item); }); }
  function queueDelete(id) { return store('readwrite', function (s) { return s.delete(id); }); }

  function recentSent() { try { return JSON.parse(localStorage.getItem(SENT_KEY) || '[]'); } catch (e) { return []; } }
  function rememberSent(data) {
    var list = recentSent().filter(function (x) { return x.purchase_id !== data.purchase_id; });
    list.unshift({ purchase_id: data.purchase_id, total_jpy: data.total_jpy, payment_method: data.payment_method, has_ticket: !!data.ticket, at: Date.now() });
    try { localStorage.setItem(SENT_KEY, JSON.stringify(list.slice(0, 30))); } catch (e) { /* 容量切れは無視 */ }
  }

  // ---------- 商品一覧 ----------
  async function loadCatalog() {
    try {
      var r = await fetch('/admin/api/catalog', { cache: 'no-store' });
      if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw new Error('status ' + r.status);
      var data = await r.json();
      try { localStorage.setItem(CATALOG_KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
      return data;
    } catch (e) {
      var cached = localStorage.getItem(CATALOG_KEY);
      if (cached) { toast('通信できないため、前回の商品一覧を使います'); return JSON.parse(cached); }
      throw e;
    }
  }
  function variantById(id) {
    var books = state.catalog ? state.catalog.books : [];
    for (var i = 0; i < books.length; i++) for (var j = 0; j < books[i].variants.length; j++) if (books[i].variants[j].id === id) return { v: books[i].variants[j], b: books[i] };
    return null;
  }
  function currentEvent() { return (state.catalog ? state.catalog.events : []).filter(function (e) { return e.id === state.eventId; })[0] || null; }
  /** 選択中のイベントの時点でその本が出ていたか。発行日がイベントの最終日(無ければ開始日)より後の本は並べない(サーバーの existedAt と同じ規則) */
  function onSale(b) {
    var ev = currentEvent();
    var last = ev ? (ev.ends_on || ev.starts_on) : null;
    return !b.published_on || !last || b.published_on <= last;
  }
  function priceOf(v) {
    var ep = v.event_prices;
    if (ep && state.eventId && Object.prototype.hasOwnProperty.call(ep, state.eventId)) return ep[state.eventId];
    return v.price_jpy;
  }
  function total() { var sum = 0; state.cart.forEach(function (q, id) { var f = variantById(id); if (f && priceOf(f.v) != null) sum += priceOf(f.v) * q; }); return sum; }
  function count() { var n = 0; state.cart.forEach(function (q) { n += q; }); return n; }
  function cartLines() {
    var lines = [];
    state.cart.forEach(function (q, id) { var f = variantById(id); if (f) lines.push({ variant_id: id, quantity: q, label: f.b.title + '(' + KIND[f.v.kind] + ')', amount: (priceOf(f.v) || 0) * q }); });
    return lines;
  }

  /** いま選んでいるイベントで、通常と違う価格が入っている品目の数 */
  function eventDiffCount() {
    var n = 0;
    (state.catalog ? state.catalog.books : []).forEach(function (b) { b.variants.forEach(function (v) { if (v.event_prices && Object.prototype.hasOwnProperty.call(v.event_prices, state.eventId)) n++; }); });
    return n;
  }
  /** 価格がどのイベントのものかの 1 行と、メニューの「このイベントの価格を直す」の行き先 */
  function renderPriceNote() {
    var note = $('#pricenote');
    var ev = (state.catalog ? state.catalog.events : []).filter(function (e) { return e.id === state.eventId; })[0];
    if (!ev) { note.hidden = true; return; }
    var href = '/admin/events/' + encodeURIComponent(ev.id);
    $('#pn-event').textContent = ev.name;
    var n = eventDiffCount();
    $('#pn-diff').textContent = n ? '通常と違う価格 ' + n + ' 件' : 'すべて通常価格';
    // 券の期限(イベントに入れてあるときだけ)。過ぎていればサーバーが購入を断るので、先に赤で知らせる
    var pt = $('#pn-ticket');
    if (ev.ticket_until) {
      var past = ev.ticket_until < todayJst();
      pt.textContent = past ? '券の期限 ' + dayJa(ev.ticket_until) + ' を過ぎています' : '券は ' + dayJa(ev.ticket_until) + ' まで';
      pt.className = past ? 'warn' : '';
      pt.hidden = false;
    } else {
      pt.hidden = true;
    }
    $('#pn-link').href = href;
    note.hidden = false;
  }
  function renderEvents() {
    var sel = $('#event'); sel.innerHTML = '';
    state.catalog.events.forEach(function (e) {
      var o = document.createElement('option'); o.value = e.id; o.textContent = e.name; o.selected = e.id === state.eventId; sel.appendChild(o);
    });
    sel.onchange = function () {
      state.eventId = sel.value;
      // イベントが変わると価格も並ぶ本も変わる。新しいイベントで扱わない(価格未定・まだ出ていない)品目はカートから外す
      var dropped = 0;
      state.cart.forEach(function (q, id) { var f = variantById(id); if (!f || !onSale(f.b) || priceOf(f.v) == null) { state.cart.delete(id); dropped++; } });
      if (dropped) toast('このイベントで扱わない品目をカートから外しました');
      renderPriceNote(); renderGrid(); renderBar();
    };
  }
  function renderGrid() {
    var grid = $('#grid'); grid.innerHTML = '';
    if (!state.catalog || !state.catalog.books.length) { grid.innerHTML = '<p class="empty">商品がありません。seed を入れてください。</p>'; return; }
    // 本ごとの行を 1 つのパネルにまとめる(行は罫線で区切る)
    var list = document.createElement('div'); list.className = 'grid-in'; grid.appendChild(list);
    state.catalog.books.filter(onSale).forEach(function (b) {
      var card = document.createElement('section'); card.className = 'book';
      card.innerHTML = '<div class="head">' + (b.cover_url ? '<img class="cover" src="' + esc(b.cover_url) + '" alt="">' : '<div class="nocover"></div>')
        + '<div><h2>' + esc(b.title) + '</h2>' + (b.event_label ? '<p class="lbl">' + esc(b.event_label) + '</p>' : '') + '</div></div>';
      var row = document.createElement('div'); row.className = 'variants';
      b.variants.forEach(function (v) {
        var qty = state.cart.get(v.id) || 0;
        var wrap = document.createElement('div'); wrap.className = 'vwrap';
        var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'v' + (qty ? ' on' : '');
        var price = priceOf(v);
        btn.disabled = price == null;
        btn.setAttribute('aria-label', b.title + ' ' + KIND[v.kind] + (price == null ? '(価格未定)' : ''));
        btn.innerHTML = '<span class="kind">' + KIND[v.kind] + '</span><span class="price">' + (price == null ? '価格未定' : (price === 0 ? '無料' : yen(price))) + '</span>' + (qty ? '<span class="qty">×' + qty + '</span>' : '');
        btn.onclick = function () { add(v.id, 1); };
        wrap.appendChild(btn);
        if (qty) {
          var minus = document.createElement('button'); minus.type = 'button'; minus.className = 'minus'; minus.textContent = '−'; minus.setAttribute('aria-label', '1 つ減らす');
          minus.onclick = function () { add(v.id, -1); };
          wrap.appendChild(minus);
        }
        row.appendChild(wrap);
      });
      card.appendChild(row); list.appendChild(card);
    });
  }
  function renderBar() {
    var n = count();
    var ok = !state.busy && n > 0;
    document.querySelectorAll('.pay button').forEach(function (b) { b.disabled = !ok; });
    $('#sum').textContent = yen(total());
    $('#count').textContent = state.busy ? '確定しています…' : n ? n + ' 点 · 決済手段を押すと確定します' : '商品をタップして数量を入れてください';
  }
  function renderNet() {
    var on = navigator.onLine;
    var el = $('#net'); el.classList.toggle('off', !on); el.title = on ? 'オンライン' : 'オフライン';
    el.textContent = on ? '' : 'オフライン';
  }
  async function refreshQueue() {
    state.queue = await queueAll();
    var pending = state.queue.filter(function (i) { return i.status !== 'failed'; }).length;
    var failed = state.queue.length - pending;
    var btn = $('#queue-btn');
    // キューが空でも送信済み一覧(QR の再表示)に行けるよう、ボタンは常に出す
    btn.hidden = false;
    btn.textContent = state.queue.length ? '未送信 ' + pending + (failed ? ' / 要確認 ' + failed : '') : '履歴';
    btn.classList.toggle('warn', failed > 0);
    btn.classList.toggle('quiet', state.queue.length === 0);
    if (!$('#queue-panel').hidden) renderQueuePanel();
  }
  function add(id, d) {
    var q = (state.cart.get(id) || 0) + d;
    if (q <= 0) state.cart.delete(id); else state.cart.set(id, q);
    renderGrid(); renderBar();
  }

  // ---------- 送信 ----------
  async function trySend(item) {
    if (!navigator.onLine) return { kind: 'offline', error: 'オフライン' };
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, SEND_TIMEOUT_MS);
    try {
      var r = await fetch('/admin/api/purchases', { method: 'POST', headers: { 'content-type': 'application/json', 'accept': 'application/json' }, body: JSON.stringify(item.body), signal: ctrl.signal });
      var isJson = /json/.test(r.headers.get('content-type') || '');
      if (!isJson) {
        // Cloudflare Access のログイン画面などに飛ばされたとき
        return { kind: 'rejected', status: r.status, error: 'サーバーの応答が想定外です(ログインが切れていませんか)。ページを開き直してください' };
      }
      var data = await r.json().catch(function () { return {}; });
      if (r.ok) return { kind: 'ok', data: data };
      if (r.status >= 500) return { kind: 'offline', error: 'サーバーエラー ' + r.status };
      return { kind: 'rejected', status: r.status, error: data.error || ('確定に失敗しました (' + r.status + ')') };
    } catch (e) {
      return { kind: 'offline', error: e && e.name === 'AbortError' ? '応答がありません(時間切れ)' : '通信できません' };
    } finally {
      clearTimeout(timer);
    }
  }

  /** 決済手段のボタンから呼ぶ。その手段で即確定する */
  async function confirmPurchase(method) {
    if (state.busy || count() === 0) return;
    // 券の期限を過ぎたイベントはサーバーが断る。オフラインだと未送信に溜まって後で失敗するだけなので、送る前に止める
    var ev = (state.catalog ? state.catalog.events : []).filter(function (e) { return e.id === state.eventId; })[0];
    if (ev && ev.ticket_until && ev.ticket_until < todayJst()) {
      toast('このイベントの券の期限(' + dayJa(ev.ticket_until) + ')を過ぎています。「イベントと価格」で期限を直してください');
      return;
    }
    if (method && PAY[method]) state.payment = method;
    state.busy = true; renderBar();
    var items = []; state.cart.forEach(function (q, id) { items.push({ variant_id: id, quantity: q }); });
    var item = {
      client_id: crypto.randomUUID(),
      body: { event_id: state.eventId, payment_method: state.payment, items: items, client_id: null },
      created_at: Date.now(),
      summary: { total_jpy: total(), payment_method: state.payment, lines: cartLines() },
      status: 'pending', error: null,
    };
    item.body.client_id = item.client_id;
    var savedCart = new Map(state.cart);
    try {
      await queuePut(item); // 先に積む。送信中にページが閉じても残る
      state.cart.clear(); renderGrid();
      var r = await trySend(item);
      if (r.kind === 'ok') {
        await queueDelete(item.client_id);
        rememberSent(r.data);
        state.last = r.data; showOverlay(r.data);
      } else if (r.kind === 'rejected') {
        await queueDelete(item.client_id);
        state.cart = savedCart; renderGrid();
        toast(r.error);
      } else {
        item.error = r.error; await queuePut(item);
        showQueuedOverlay(item);
      }
    } catch (e) {
      state.cart = savedCart; renderGrid();
      toast('保存できませんでした: ' + (e && e.message ? e.message : e));
    } finally {
      state.busy = false; renderBar(); await refreshQueue();
    }
  }

  async function flushQueue(manual) {
    if (state.flushing) return;
    if (!navigator.onLine) { if (manual) toast('オフラインです'); return; }
    state.flushing = true;
    var sent = 0;
    try {
      var items = (await queueAll()).filter(function (i) { return i.status !== 'failed' || manual; }).sort(function (a, b) { return a.created_at - b.created_at; });
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var r = await trySend(item);
        if (r.kind === 'ok') { await queueDelete(item.client_id); rememberSent(r.data); sent++; }
        else if (r.kind === 'rejected') { item.status = 'failed'; item.error = r.error; await queuePut(item); }
        else { item.error = r.error; await queuePut(item); break; }
      }
    } finally {
      state.flushing = false;
      await refreshQueue();
      if (sent) toast(sent + ' 件を送信しました。券は「履歴」の送信済み一覧から表示できます');
    }
  }

  // ---------- 画面 ----------
  function showOverlay(data) {
    var ov = $('#overlay');
    $('#ov-total').textContent = yen(data.total_jpy);
    $('#ov-meta').textContent = PAY[data.payment_method] + ' / 購入 ' + data.purchase_id;
    var qr = $('#ov-qr'), url = $('#ov-url'), note = $('#ov-note'), code = $('#ov-code');
    if (data.ticket) {
      qr.innerHTML = data.ticket.qr_svg; qr.hidden = false;
      url.textContent = data.ticket.url; url.hidden = false;
      // QR が読めないときは、このコードをトップページの入力欄に打ってもらう
      if (code) { code.textContent = 'ダウンロードコード ' + (data.ticket.code || ''); code.hidden = !data.ticket.code; }
      note.textContent = 'お客さまにこの QR を読んでもらってください。期限は ' + data.ticket.exp_label + ' までです。';
      $('#ov-copy').hidden = false;
    } else {
      qr.hidden = true; url.hidden = true; $('#ov-copy').hidden = true;
      if (code) code.hidden = true;
      note.textContent = '紙のみのお買い上げ。ダウンロード券はありません。';
    }
    $('#ov-void').hidden = false;
    ov.hidden = false; window.scrollTo(0, 0);
  }
  function showQueuedOverlay(item) {
    var ov = $('#overlay');
    $('#ov-total').textContent = yen(item.summary.total_jpy);
    $('#ov-meta').textContent = PAY[item.summary.payment_method] + ' / 未送信(' + item.error + ')';
    $('#ov-qr').hidden = true; $('#ov-url').hidden = true; $('#ov-copy').hidden = true; $('#ov-void').hidden = true;
    var hasEbook = item.summary.lines.some(function (l) { return !/\(紙\)$/.test(l.label); });
    $('#ov-note').textContent = '通信できないため、この購入は端末に保存しました。回線が戻ると自動で送ります。'
      + (hasEbook ? ' ダウンロード券(QR)は送信後に「未送信」ボタンの送信済み一覧から表示できます。お客さまには少し待ってもらうか、あとで渡してください。' : '');
    ov.hidden = false; window.scrollTo(0, 0);
    state.last = null;
  }
  async function voidLast() {
    if (!state.last) return;
    if (!confirm('この購入を取り消します。券も無効になります。よろしいですか?')) return;
    var r = await fetch('/admin/api/purchases/' + encodeURIComponent(state.last.purchase_id) + '/void', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'POS から取り消し' }) }).catch(function () { return null; });
    if (!r || !r.ok) { toast('取り消しできませんでした' + (r ? ' (' + r.status + ')' : '(通信できません)')); return; }
    $('#overlay').hidden = true; state.last = null; toast('取り消しました');
  }
  function renderQueuePanel() {
    var box = $('#queue-list'); box.innerHTML = '';
    if (!state.queue.length) box.innerHTML = '<p class="none">未送信の購入はありません。</p>';
    state.queue.slice().sort(function (a, b) { return a.created_at - b.created_at; }).forEach(function (item) {
      var el = document.createElement('div'); el.className = 'qitem' + (item.status === 'failed' ? ' failed' : '');
      el.innerHTML = '<div class="q-top"><b>' + yen(item.summary.total_jpy) + '</b> <span class="muted small">' + PAY[item.summary.payment_method] + ' / ' + timeJa(item.created_at) + '</span></div>'
        + '<ul>' + item.summary.lines.map(function (l) { return '<li>' + esc(l.label) + ' × ' + l.quantity + '</li>'; }).join('') + '</ul>'
        + (item.error ? '<p class="small ' + (item.status === 'failed' ? 'err' : 'muted') + '">' + esc(item.error) + '</p>' : '')
        + '<div class="actions"><button type="button" data-act="retry">再送する</button><button type="button" class="btn-danger" data-act="drop">削除</button></div>';
      el.querySelector('[data-act=retry]').onclick = async function () { item.status = 'pending'; item.error = null; await queuePut(item); await flushQueue(true); };
      el.querySelector('[data-act=drop]').onclick = async function () { if (confirm('この未送信の購入を削除します。記録には残りません。')) { await queueDelete(item.client_id); await refreshQueue(); } };
      box.appendChild(el);
    });
    var sent = recentSent();
    var sbox = $('#sent-list'); sbox.innerHTML = '';
    if (!sent.length) sbox.innerHTML = '<p class="none">まだありません。</p>';
    sent.slice(0, 10).forEach(function (s) {
      var a = document.createElement('a'); a.className = 'sent'; a.href = '/admin/purchases/' + encodeURIComponent(s.purchase_id);
      a.innerHTML = '<span><b>' + yen(s.total_jpy) + '</b> <span class="muted small">' + PAY[s.payment_method] + ' / ' + timeJa(s.at) + '</span></span><span class="go">' + (s.has_ticket ? 'QR を表示 ›' : '券なし ›') + '</span>';
      sbox.appendChild(a);
    });
  }

  // ---------- 起動 ----------
  async function init() {
    document.querySelectorAll('.pay button').forEach(function (b) { b.onclick = function () { confirmPurchase(b.dataset.pay); }; });
    $('#ov-next').onclick = function () { $('#overlay').hidden = true; };
    $('#ov-void').onclick = voidLast;
    $('#ov-copy').onclick = function () {
      var u = $('#ov-url').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { toast('URL をコピーしました'); });
    };
    $('#queue-btn').onclick = function () { renderQueuePanel(); $('#queue-panel').hidden = false; };
    $('#queue-close').onclick = function () { $('#queue-panel').hidden = true; };
    $('#queue-flush').onclick = function () { flushQueue(true); };
    window.addEventListener('online', function () { renderNet(); flushQueue(false); });
    window.addEventListener('offline', renderNet);
    renderNet();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).catch(function () { /* 開発中の http などでは失敗してよい */ });

    try {
      state.catalog = await loadCatalog();
      // 価格表から戻ってきたときは ?event= のイベントを選ぶ。無ければ開催中(または一番新しい)イベント
      var wanted = new URLSearchParams(location.search).get('event');
      var known = wanted && state.catalog.events.some(function (e) { return e.id === wanted; });
      state.eventId = known ? wanted : state.catalog.default_event_id;
      if (wanted) history.replaceState(null, '', '/admin');
      renderEvents(); renderPriceNote(); renderGrid(); renderBar();
    } catch (e) {
      $('#grid').innerHTML = '<p class="empty">商品を読み込めませんでした。通信できる場所で一度開いてください。</p>';
    }
    await refreshQueue();
    flushQueue(false);
    setInterval(function () { if (state.queue.length) flushQueue(false); }, 30000);
  }
  init();
})();
