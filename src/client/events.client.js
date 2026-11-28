/* イベントと価格の管理画面のクライアント。/admin/events.js として配信される。
 * 初期表示はサーバー(src/views/events.ts)が描き切っている。ここは操作だけを足す。
 * - 一覧(data-page="events"): イベントの追加 → /admin/events/<id> へ
 * - 価格表(data-page="prices"): 価格の保存(変更のあるセルだけ PUT)、通常価格に戻す、別イベントからコピー、名前・日付・券の期限の編集、削除
 * id・class・data-* は views/events.ts と揃えてある。セルの文言(hintText)も views 側と同じにしておく
 */
(function () {
  'use strict';
  var WEEKDAY = '日月火水木金土';
  var MAX_PRICE = 1000000;
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var root = document.querySelector('[data-page]');
  if (!root) return;
  var page = root.getAttribute('data-page');

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast' + ($('.bar') ? '' : ' plain');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }
  function yen(n) { return '¥' + Number(n).toLocaleString('ja-JP'); }
  function priceLabel(n) { return n === 0 ? '無料' : yen(n); }
  function fmtNum(n) { return n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('ja-JP'); }
  function fmtDate(d, year) {
    var p = d.split('-').map(Number);
    var w = WEEKDAY[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
    return (year === false ? '' : p[0] + '/') + p[1] + '/' + p[2] + '(' + w + ')';
  }
  function dateRange(s, e) {
    if (!s && !e) return null;
    if (s && (!e || e === s)) return e ? fmtDate(s) : fmtDate(s) + ' 〜';
    if (!s) return '〜 ' + fmtDate(e);
    return fmtDate(s) + ' 〜 ' + fmtDate(e, e.slice(0, 4) !== s.slice(0, 4));
  }
  /** 券の期限の 1 行。views/events.ts の ticketLine と同じ文言 */
  function ticketLine(e, ttlDays) {
    if (!e.ticket_until) return { text: '券は購入から ' + ttlDays + ' 日', bad: false };
    if (e.ticket_expired) return { text: '券の期限 ' + fmtDate(e.ticket_until) + ' を過ぎています', bad: true };
    return { text: '券は ' + fmtDate(e.ticket_until) + ' まで', bad: false };
  }
  /** 券の期限は開催日(終了日、無ければ開始日)以降。サーバーと同じ確認を先にして、欄の近くで知らせる */
  function untilBeforeEvent(starts, ends, until) {
    var last = ends || starts;
    return !!(until && last && until < last);
  }

  /** JSON API を呼ぶ。失敗は Error(message は画面に出せる日本語)で投げる */
  async function api(method, url, body) {
    var r;
    try {
      r = await fetch(url, {
        method: method,
        headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      });
    } catch (e) {
      throw new Error('通信できません。電波を確かめてもう一度試してください');
    }
    var ct = r.headers.get('content-type') || '';
    if (ct.indexOf('application/json') < 0) {
      // Cloudflare Access のログイン画面などに飛ばされたとき
      throw new Error('サーバーの応答が想定外です(ログインが切れていませんか)。ページを開き直してください');
    }
    var data = await r.json().catch(function () { return null; });
    if (!r.ok) throw new Error((data && data.error) || ('うまくいきませんでした(' + r.status + ')'));
    return data;
  }

  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; if (label) btn.textContent = label; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    else { if (btn.dataset.label) btn.textContent = btn.dataset.label; btn.removeAttribute('aria-busy'); btn.disabled = false; }
  }

  function showErr(el, msg) { if (el) el.textContent = msg || ''; }

  if (page === 'events') initList();
  if (page === 'prices') initPrices();

  // ---------- 一覧: イベントを追加 ----------
  function initList() {
    var form = $('#new-event');
    if (!form) return;
    var err = $('#ne-err');
    var btn = $('#ne-submit');
    var name = $('#ne-name'), starts = $('#ne-starts'), ends = $('#ne-ends'), until = $('#ne-until'), id = $('#ne-id'), copy = $('#ne-copy');

    // 見出し行の「イベントを追加」: フォームまで送って名前の欄にカーソルを置く
    var jump = $('#ne-jump');
    if (jump) jump.addEventListener('click', function (ev) {
      ev.preventDefault();
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      name.focus({ preventScroll: true });
    });

    [name, starts, ends, until, id].forEach(function (el) { el.addEventListener('input', function () { el.removeAttribute('aria-invalid'); showErr(err, ''); }); });

    function fail(el, msg) {
      showErr(err, msg);
      if (el) {
        el.setAttribute('aria-invalid', 'true');
        if (el === id) $('details.more', form).open = true;
        el.focus();
      }
    }

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (btn.disabled) return;
      var n = name.value.trim();
      var i = id.value.trim();
      if (!n) return fail(name, '名前を入れてください');
      if (starts.value && ends.value && starts.value > ends.value) return fail(ends, '終了日が開始日より前です');
      if (untilBeforeEvent(starts.value, ends.value, until.value)) return fail(until, '券の期限が開催日より前です');
      if (i && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(i)) return fail(id, 'ID は小文字の英数字とハイフン(41 文字まで)にしてください');
      showErr(err, '');
      busy(btn, true, '追加しています…');
      try {
        var data = await api('POST', '/admin/api/events', {
          id: i || undefined,
          name: n,
          starts_on: starts.value || null,
          ends_on: ends.value || null,
          ticket_until: until.value || null,
          copy_from: copy.value || undefined,
        });
        location.href = '/admin/events/' + encodeURIComponent(data.event.id);
      } catch (e) {
        busy(btn, false);
        var msg = e.message;
        fail(/ID/.test(msg) ? id : /券の期限/.test(msg) ? until : /終了日/.test(msg) ? ends : /開始日/.test(msg) ? starts : /名前/.test(msg) ? name : null, msg);
        toast(msg);
      }
    });
  }

  // ---------- 価格表 ----------
  function initPrices() {
    var eventId = root.getAttribute('data-event');
    var saveBtn = $('#save'), revertBtn = $('#revert'), status = $('#status');
    var inputs = $$('input[data-book]');
    var leaving = false;
    var busyNow = false;

    /** 入力を正規化する。全角数字・桁区切り・円記号・空白を外す。数字以外が残れば null(不正) */
    function norm(v) {
      var s = String(v || '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
        .replace(/[,，、\s¥￥円]/g, '');
      if (s === '') return '';
      if (!/^\d+$/.test(s)) return null;
      var n = Number(s);
      if (n > MAX_PRICE) return null;
      return String(n);
    }

    function tdOf(inp) { return inp.closest('td'); }

    /** views/events.ts の hintText と同じ文言 */
    function hintText(state, def) {
      if (state === 'override') return def === '' ? '通常は未定' : '通常 ' + priceLabel(Number(def));
      if (state === 'inherit') return '通常価格 ' + priceLabel(Number(def)) + ' で売る';
      if (state === 'undecided') return '未定 · POS で選べません';
      return '品目なし · 入れると作られます';
    }

    /** セルの見た目(状態・未保存・不正)を入力値から引き直す */
    function refresh(inp) {
      var td = tdOf(inp);
      var v = norm(inp.value);
      var def = td.getAttribute('data-default');
      var hasVariant = td.getAttribute('data-variant') === '1';
      var invalid = v === null;
      var state = inp.value.trim() !== '' ? 'override' : !hasVariant ? 'none' : def === '' ? 'undecided' : 'inherit';
      var dirty = invalid || v !== inp.getAttribute('data-saved');
      td.setAttribute('data-state', state);
      td.classList.toggle('dirty', dirty);
      td.classList.toggle('invalid', invalid);
      if (invalid) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
      var ht = $('.ht', td);
      var text = invalid ? '0 以上の整数(円)で入れてください' : hintText(state, def);
      if (!invalid && state === 'override' && !hasVariant) text += ' · 保存すると品目が作られます';
      if (!invalid && dirty && state !== 'override' && inp.getAttribute('data-saved') !== '') text = '通常価格に戻す · ' + text;
      ht.textContent = text;
      var chip = $('.chip.ov', td);
      var showChip = state === 'override' && !invalid;
      if (showChip && !chip) { chip = document.createElement('span'); chip.className = 'chip ov'; chip.textContent = 'このイベントだけ'; $('.hint', td).appendChild(chip); }
      if (!showChip && chip) chip.remove();
      $('.reset', td).hidden = inp.value.trim() === '';
      return { dirty: dirty, invalid: invalid };
    }

    function dirtyInputs() { return inputs.filter(function (i) { return tdOf(i).classList.contains('dirty'); }); }

    function updateBar(msg, cls) {
      var d = dirtyInputs();
      var bad = inputs.filter(function (i) { return tdOf(i).classList.contains('invalid'); });
      saveBtn.disabled = busyNow || d.length === 0;
      revertBtn.hidden = d.length === 0;
      revertBtn.disabled = busyNow;
      status.className = '';
      if (msg) { status.textContent = msg; if (cls) status.className = cls; return; }
      if (bad.length) { status.textContent = '直してほしい欄が ' + bad.length + ' 件あります'; status.className = 'bad'; }
      else if (d.length) { status.textContent = '未保存の変更 ' + d.length + ' 件'; status.className = 'dirty'; }
      else status.textContent = '変更はありません';
    }

    inputs.forEach(function (inp) {
      inp.addEventListener('input', function () { refresh(inp); updateBar(); });
      // 離れたら桁区切りで整える(不正なら触らない)
      inp.addEventListener('blur', function () {
        var v = norm(inp.value);
        if (v !== null) inp.value = fmtNum(v);
      });
      // Enter で次の欄へ(表計算と同じ感覚)。最後の欄なら保存
      inp.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        var i = inputs.indexOf(inp);
        if (i < inputs.length - 1) { inputs[i + 1].focus(); inputs[i + 1].select(); }
        else save();
      });
    });

    $$('button.reset').forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = document.getElementById(b.getAttribute('data-reset'));
        inp.value = '';
        refresh(inp); updateBar();
        inp.focus();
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

    /** サーバーから返った table で画面を引き直す */
    function applyTable(t) {
      var known = {};
      inputs.forEach(function (i) { known[i.getAttribute('data-book') + '/' + i.getAttribute('data-kind')] = i; });
      var missing = false;
      t.books.forEach(function (b) {
        b.cells.forEach(function (c) {
          var inp = known[b.id + '/' + c.kind];
          if (!inp) { missing = true; return; }
          var td = tdOf(inp);
          td.setAttribute('data-default', c.default_price_jpy === null ? '' : String(c.default_price_jpy));
          td.setAttribute('data-variant', c.variant_id ? '1' : '0');
          inp.setAttribute('data-saved', c.price_jpy === null ? '' : String(c.price_jpy));
          inp.value = fmtNum(c.price_jpy);
          inp.placeholder = c.default_price_jpy === null ? '未定' : fmtNum(c.default_price_jpy);
          refresh(inp);
        });
      });
      $('#ev-overrides').textContent = String(t.event.overrides);
      // 本が増えた・減ったときは描き直したほうが早い(セルの数は本 × 売る種類の数。種類の数は決め打ちしない)
      var cells = 0;
      t.books.forEach(function (b) { cells += b.cells.length; });
      if (missing || cells !== inputs.length) { leaving = true; location.reload(); }
    }

    async function save() {
      if (busyNow) return;
      inputs.forEach(refresh);
      var d = dirtyInputs();
      if (d.length === 0) { updateBar(); return; }
      var bad = d.filter(function (i) { return tdOf(i).classList.contains('invalid'); });
      if (bad.length) {
        updateBar();
        toast('価格は 0 以上の整数(円)で入れてください');
        bad[0].focus();
        return;
      }
      var prices = d.map(function (i) {
        var v = norm(i.value);
        return { book_id: i.getAttribute('data-book'), kind: i.getAttribute('data-kind'), price_jpy: v === '' ? null : Number(v) };
      });
      busyNow = true;
      busy(saveBtn, true, '保存中…');
      updateBar('保存しています…');
      try {
        var data = await api('PUT', '/admin/api/events/' + encodeURIComponent(eventId) + '/prices', { prices: prices });
        busyNow = false; busy(saveBtn, false);
        applyTable(data.table);
        updateBar(prices.length + ' 件を保存しました');
        toast('保存しました');
      } catch (e) {
        busyNow = false; busy(saveBtn, false);
        updateBar('保存できませんでした: ' + e.message, 'bad');
        toast(e.message);
      }
    }

    saveBtn.addEventListener('click', save);
    revertBtn.addEventListener('click', function () {
      dirtyInputs().forEach(function (i) { i.value = fmtNum(i.getAttribute('data-saved')); refresh(i); });
      updateBar('変更を取り消しました');
    });

    // ---------- 別のイベントからコピー ----------
    var copyBtn = $('#copy-run'), copySel = $('#copy-from'), copyErr = $('#copy-err');
    if (copyBtn && copySel) {
      copyBtn.addEventListener('click', async function () {
        var opt = copySel.options[copySel.selectedIndex];
        if (!opt) return;
        var d = dirtyInputs().length;
        var msg = '「' + opt.textContent + '」の価格で、このイベントの価格を丸ごと置き換えます。\nいま入っている「このイベントの価格」はすべて消えます。';
        if (d) msg += '\n\n未保存の変更 ' + d + ' 件も捨てられます。';
        if (!confirm(msg)) return;
        showErr(copyErr, '');
        busyNow = true; updateBar('コピーしています…');
        busy(copyBtn, true, 'コピー中…');
        try {
          var data = await api('POST', '/admin/api/events/' + encodeURIComponent(eventId) + '/prices/copy', { from: copySel.value });
          busyNow = false; busy(copyBtn, false);
          applyTable(data.table);
          updateBar((opt.getAttribute('data-name') || opt.textContent) + ' からコピーしました');
          toast('コピーしました');
        } catch (e) {
          busyNow = false; busy(copyBtn, false);
          updateBar();
          showErr(copyErr, e.message);
          toast(e.message);
        }
      });
    }

    // ---------- 名前・日付・券の期限の編集 ----------
    var edForm = $('#edit-form');
    if (edForm) {
      var edName = $('#ed-name'), edStarts = $('#ed-starts'), edEnds = $('#ed-ends'), edUntil = $('#ed-until'), edErr = $('#ed-err'), edBtn = $('#ed-submit');
      var details = $('#edit-event');
      var ttlDays = Number(root.getAttribute('data-ttl-days')) || 365;
      var orig = { name: edName.value, starts: edStarts.value, ends: edEnds.value, until: edUntil.value };
      [edName, edStarts, edEnds, edUntil].forEach(function (el) { el.addEventListener('input', function () { el.removeAttribute('aria-invalid'); showErr(edErr, ''); }); });
      $('#ed-cancel').addEventListener('click', function () {
        edName.value = orig.name; edStarts.value = orig.starts; edEnds.value = orig.ends; edUntil.value = orig.until;
        showErr(edErr, ''); details.open = false; $('summary', details).focus();
      });
      edForm.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        if (edBtn.disabled) return;
        var n = edName.value.trim();
        if (!n) { showErr(edErr, '名前を入れてください'); edName.setAttribute('aria-invalid', 'true'); edName.focus(); return; }
        if (edStarts.value && edEnds.value && edStarts.value > edEnds.value) { showErr(edErr, '終了日が開始日より前です'); edEnds.setAttribute('aria-invalid', 'true'); edEnds.focus(); return; }
        if (untilBeforeEvent(edStarts.value, edEnds.value, edUntil.value)) { showErr(edErr, '券の期限が開催日より前です'); edUntil.setAttribute('aria-invalid', 'true'); edUntil.focus(); return; }
        busy(edBtn, true, '保存中…');
        try {
          var data = await api('PATCH', '/admin/api/events/' + encodeURIComponent(eventId), {
            name: n, starts_on: edStarts.value || null, ends_on: edEnds.value || null, ticket_until: edUntil.value || null,
          });
          var e = data.event;
          // 日付が変わると、並ぶ本(その時点で出ていた本)も変わるので描き直す
          if ((e.starts_on || '') !== orig.starts || (e.ends_on || '') !== orig.ends) { leaving = true; location.reload(); return; }
          $('#ev-name').textContent = e.name;
          $('#ev-date').textContent = dateRange(e.starts_on, e.ends_on) || '日付なし';
          $('#ev-now').hidden = !e.is_current;
          var tl = ticketLine(e, ttlDays);
          var tlEl = $('#ev-ticket');
          tlEl.textContent = tl.text;
          tlEl.classList.toggle('bad', tl.bad);
          document.title = e.name + ' の価格 | 428lab books';
          edName.value = e.name; edStarts.value = e.starts_on || ''; edEnds.value = e.ends_on || ''; edUntil.value = e.ticket_until || '';
          orig = { name: edName.value, starts: edStarts.value, ends: edEnds.value, until: edUntil.value };
          showErr(edErr, '');
          details.open = false;
          toast('保存しました');
        } catch (err) {
          showErr(edErr, err.message);
          toast(err.message);
        } finally {
          busy(edBtn, false);
        }
      });
    }

    // ---------- 削除 ----------
    var delBtn = $('#del-run'), delErr = $('#del-err');
    if (delBtn) {
      delBtn.addEventListener('click', async function () {
        if (delBtn.disabled) return;
        var name = $('#ev-name').textContent;
        if (!confirm('「' + name + '」を削除します。このイベントの価格も消えます。元に戻せません。')) return;
        showErr(delErr, '');
        busy(delBtn, true, '削除中…');
        try {
          await api('DELETE', '/admin/api/events/' + encodeURIComponent(eventId));
          leaving = true;
          location.href = '/admin/events';
        } catch (e) {
          busy(delBtn, false);
          // 取り消した購入しか無いイベントは件数 0 でもサーバーが断る(409)。そのときはボタンを止めたままにする
          delBtn.disabled = /購入の記録/.test(e.message);
          showErr(delErr, e.message);
          toast(e.message);
        }
      });
    }

    inputs.forEach(refresh);
    updateBar();
  }
})();
