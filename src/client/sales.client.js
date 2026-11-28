/* 売上の後入力 /admin/sales のクライアント。/admin/sales.js として配信される。
 * 初期表示はサーバー(src/views/sales.ts)が描き切っている。ここは操作だけを足す。
 * - 数量を入れると、そのセルの金額・本ごとの計・月の合計を引き直し、変更のあるセルに印を付ける
 * - 保存は PUT /admin/api/sales に入力できる全セル(数量 0 を含む)を送り、返ってきた grid で描き直す
 *   (価格未定で入力できないセルは送らない。送ると 0 として既存の行が消えてしまうため)
 * - 未保存のまま離れようとしたら beforeunload で止める。イベントと月の選び直しは GET で開き直す
 * id・class・data-* は views/sales.ts と揃えてある。単価と金額の文言(calc)も views 側と同じにしておく
 */
(function () {
  'use strict';
  var MAX_QTY = 100000;
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var root = document.querySelector('[data-page="sales"]');
  if (!root || !root.getAttribute('data-event')) return;
  var eventId = root.getAttribute('data-event');
  var month = root.getAttribute('data-month');
  var saveBtn = $('#save'), revertBtn = $('#revert'), status = $('#status');
  var inputs = $$('#stable input[data-book]');
  var leaving = false;
  var busyNow = false;

  function yen(n) { return '¥' + Number(n).toLocaleString('ja-JP'); }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3000);
  }
  function dateTimeJa(sec) {
    return new Date(sec * 1000).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // ---------- イベントと月の選び直し ----------
  var pick = $('#pick');
  if (pick) {
    var go = $('#pick-go');
    if (go) go.hidden = true; // JS があれば選んだ時点で開き直す
    $('#pick-event').addEventListener('change', function () { pick.submit(); });
    $('#pick-month').addEventListener('change', function () { if (/^\d{4}-\d{2}$/.test(this.value)) pick.submit(); });
  }

  if (!saveBtn || inputs.length === 0) return;

  /** 入力を正規化する。全角数字・桁区切り・空白を外す。空は 0。数字以外や上限超えは null(不正) */
  function norm(v) {
    var s = String(v || '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); }).replace(/[,，、\s冊]/g, '');
    if (s === '') return 0;
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    return n > MAX_QTY ? null : n;
  }
  function saved(inp) { return Number(inp.getAttribute('data-saved') || 0); }
  function tdOf(inp) { return inp.closest('td'); }
  function enabled() { return inputs.filter(function (i) { return !i.disabled; }); }

  /** セルの単価と金額。数量が保存済みのままなら入れたときの単価、変えたなら(保存時に写る)いまの価格 */
  function calc(td, inp) {
    var price = td.getAttribute('data-price'), unit = td.getAttribute('data-unit');
    var q = norm(inp.value);
    var same = q === saved(inp) && q > 0 && unit !== '';
    var u = same ? Number(unit) : price === '' ? null : Number(price);
    return {
      q: q,
      unit: u === null ? '' : '@' + yen(u),
      amt: q && u !== null ? yen(u * q) : '',
      amount: q && u !== null ? u * q : 0,
      was: same && price !== '' && Number(price) !== Number(unit) ? '保存し直すと ' + yen(Number(price)) : '',
    };
  }

  /** セルの見た目(変更・不正・金額)を引き直す */
  function refresh(inp) {
    var td = tdOf(inp);
    var c = calc(td, inp);
    var invalid = c.q === null;
    var dirty = invalid || c.q !== saved(inp);
    td.classList.toggle('dirty', dirty && !invalid);
    td.classList.toggle('invalid', invalid);
    if (invalid) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
    var u = $('.unit', td), a = $('.amt', td), w = $('.was', td);
    if (u) u.textContent = invalid ? '0 以上の整数' : c.unit;
    if (a) a.textContent = invalid ? '' : c.amt;
    if (w) w.textContent = invalid ? '' : c.was;
    return { dirty: dirty, invalid: invalid, q: invalid ? 0 : c.q, amount: invalid ? 0 : c.amount };
  }

  /** 本ごとの計と、種類ごと・月の合計を引き直す */
  function totals() {
    var byKind = { paper: { q: 0, a: 0 }, ebook: { q: 0, a: 0 }, set: { q: 0, a: 0 } };
    var all = { q: 0, a: 0 };
    $$('#stable tbody tr[data-book-row]').forEach(function (tr) {
      var rq = 0, ra = 0;
      $$('td.c', tr).forEach(function (td) {
        var inp = $('input', td);
        var r;
        if (inp.disabled) {
          // 入力できないセル(価格未定)に入っている数は、そのときの単価で数えるだけ
          var q = saved(inp), u = td.getAttribute('data-unit');
          r = { q: q, amount: q && u !== '' ? q * Number(u) : 0 };
        } else r = refresh(inp);
        rq += r.q; ra += r.amount;
        var k = byKind[td.getAttribute('data-kind')];
        if (k) { k.q += r.q; k.a += r.amount; }
      });
      $('td.rt .q', tr).textContent = rq + ' 冊';
      $('td.rt .a', tr).textContent = yen(ra);
      all.q += rq; all.a += ra;
    });
    Object.keys(byKind).forEach(function (k) {
      var td = $('tfoot [data-total="' + k + '"]');
      if (td) td.textContent = byKind[k].q + ' 冊 · ' + yen(byKind[k].a);
    });
    var g = $('#grand');
    if (g) { $('.q', g).textContent = all.q + ' 冊'; $('.a', g).textContent = yen(all.a); }
  }

  function dirtyInputs() { return enabled().filter(function (i) { var td = tdOf(i); return td.classList.contains('dirty') || td.classList.contains('invalid'); }); }

  function updateBar(msg, cls) {
    var d = dirtyInputs();
    var bad = d.filter(function (i) { return tdOf(i).classList.contains('invalid'); });
    saveBtn.disabled = busyNow || d.length === 0;
    revertBtn.hidden = d.length === 0;
    revertBtn.disabled = busyNow;
    status.className = 'status';
    if (msg) { status.textContent = msg; if (cls) status.classList.add(cls); return; }
    if (bad.length) { status.textContent = '直してほしい欄が ' + bad.length + ' 件あります'; status.classList.add('bad'); }
    else if (d.length) { status.textContent = '変更 ' + d.length + ' 件(未保存)'; status.classList.add('dirty'); }
    else status.textContent = '変更はありません';
  }

  inputs.forEach(function (inp) {
    if (inp.disabled) return;
    inp.addEventListener('input', function () { totals(); updateBar(); });
    inp.addEventListener('focus', function () { inp.select(); });
    // 離れたら半角の数字に整える(不正なら触らない。0 は空欄)
    inp.addEventListener('blur', function () {
      var v = norm(inp.value);
      if (v !== null) inp.value = v ? String(v) : '';
    });
    // Enter で次の欄へ(表計算と同じ感覚)。最後の欄なら保存
    inp.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      var list = enabled();
      var i = list.indexOf(inp);
      if (i < list.length - 1) list[i + 1].focus(); else save();
    });
  });

  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(); }
  });

  window.addEventListener('beforeunload', function (e) {
    if (leaving || dirtyInputs().length === 0) return;
    e.preventDefault();
    e.returnValue = '';
  });

  /** JSON API を呼ぶ。失敗は Error(message は画面に出せる日本語)で投げる */
  async function api(method, url, body) {
    var r;
    try {
      r = await fetch(url, { method: method, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
    } catch (e) {
      throw new Error('通信できません。電波を確かめてもう一度試してください');
    }
    if ((r.headers.get('content-type') || '').indexOf('application/json') < 0) {
      // Cloudflare Access のログイン画面などに飛ばされたとき
      throw new Error('サーバーの応答が想定外です(ログインが切れていませんか)。ページを開き直してください');
    }
    var data = await r.json().catch(function () { return null; });
    if (!r.ok) throw new Error((data && data.error) || ('保存できませんでした(' + r.status + ')'));
    return data;
  }

  /** 返ってきた grid で画面を引き直す */
  function applyGrid(g) {
    var known = {};
    inputs.forEach(function (i) { known[i.getAttribute('data-book') + '/' + i.getAttribute('data-kind')] = i; });
    var missing = false;
    g.books.forEach(function (b) {
      b.cells.forEach(function (c) {
        var inp = known[b.id + '/' + c.kind];
        if (!inp) { missing = true; return; }
        var td = tdOf(inp);
        // 価格が未定 ⇔ 入力できない、が変わったときは描き直す
        if ((c.price_jpy === null) !== inp.disabled) missing = true;
        td.setAttribute('data-price', c.price_jpy === null ? '' : String(c.price_jpy));
        td.setAttribute('data-unit', c.unit_price_jpy === null ? '' : String(c.unit_price_jpy));
        inp.setAttribute('data-saved', c.quantity ? String(c.quantity) : '');
        inp.value = c.quantity ? String(c.quantity) : '';
      });
    });
    // 本が増えた・減ったときは描き直す(セルの数は本 × 売る種類の数。種類の数は決め打ちしない)
    var cells = 0;
    g.books.forEach(function (b) { cells += b.cells.length; });
    if (missing || cells !== inputs.length) { leaving = true; location.reload(); return; }
    totals();
    var up = $('#updated');
    if (up) up.textContent = g.updated_at ? '最終更新 ' + dateTimeJa(g.updated_at) : 'この月はまだ入力がありません';
    renderMonths(g.months);
  }

  function renderMonths(months) {
    var nav = $('#months');
    if (!nav) return;
    var html = '<span class="k">入力のある月</span>';
    if (!months.length) html += '<span>まだありません</span>';
    months.forEach(function (m) {
      html += '<a href="/admin/sales?event=' + encodeURIComponent(eventId) + '&amp;month=' + m.month + '"' + (m.month === month ? ' aria-current="page"' : '') + '>'
        + m.month + '<span>' + m.quantity + ' 冊</span></a>';
    });
    nav.innerHTML = html;
  }

  async function save() {
    if (busyNow) return;
    totals();
    var d = dirtyInputs();
    if (d.length === 0) { updateBar(); return; }
    var bad = d.filter(function (i) { return tdOf(i).classList.contains('invalid'); });
    if (bad.length) { updateBar(); toast('数量は 0 以上の整数で入れてください'); bad[0].focus(); return; }
    var entries = enabled().map(function (i) { return { book_id: i.getAttribute('data-book'), kind: i.getAttribute('data-kind'), quantity: norm(i.value) }; });
    busyNow = true;
    saveBtn.textContent = '保存中…';
    updateBar('保存しています…');
    try {
      var data = await api('PUT', '/admin/api/sales', { event_id: eventId, month: month, entries: entries });
      busyNow = false; saveBtn.textContent = '保存';
      applyGrid(data.grid);
      updateBar(d.length + ' 件を保存しました', 'ok');
      toast('保存しました');
    } catch (e) {
      busyNow = false; saveBtn.textContent = '保存';
      updateBar('保存できませんでした: ' + e.message, 'bad');
      toast(e.message);
    }
  }

  saveBtn.addEventListener('click', save);
  revertBtn.addEventListener('click', function () {
    dirtyInputs().forEach(function (i) { i.value = i.getAttribute('data-saved'); });
    totals();
    updateBar('変更を取り消しました');
  });

  totals();
  updateBar();
})();
