'use strict';
// 現場手帖（気づき帳のスマホ版）：電波がなくても書ける。書いたものはこの端末の中（ブラウザの保存場所）に残る。
// PCへは「PCへ送る」でファイルにして Dropbox に保存 → PCの完成図書アプリが取り込む。

const KEY = 'kizuki.v1';
const KINDS = ['提案', '愚痴', '名言', '書類', '工程', '安全', '品質', '段取り・道具', 'お金', '人・やり取り', 'その他'];
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let db = load();
let edit = null;        // 直している1件
let kind = db.lastKind || 'その他';

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '{}');
    const OLD = { 'そのほか': 'その他', '人・やりとり': '人・やり取り' }; // 前の名前（ひらがな）で書いたもの
    const items = (d.items || []).map((i) => ({ ...i, kind: OLD[i.kind] || i.kind }));
    return { items, deleted: d.deleted || [], device: d.device || '', lastKind: OLD[d.lastKind] || d.lastKind || '' };
  } catch (e) { return { items: [], deleted: [], device: '', lastKind: '' }; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('保存できませんでした（端末の空きが足りないかもしれません）', true); }
}
function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '');
  return Date.now().toString(16) + Math.random().toString(16).slice(2, 14);
}
function now() { // PCと同じく、日本の時刻で残す
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function stamp() { return today().replace(/-/g, '') + '-' + new Date().toTimeString().slice(0, 5).replace(':', ''); }
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, err ? 6000 : 2500);
}

// ---------- 書く ----------
function renderKinds() {
  $('#kinds').innerHTML = KINDS.map((k) => `<button type="button" class="kind${k === kind ? ' on' : ''}" data-k="${esc(k)}">${esc(k)}</button>`).join('');
  $('#kinds').querySelectorAll('.kind').forEach((b) => { b.onclick = () => { kind = b.dataset.k; renderKinds(); }; });
}
function fillForm() {
  const e = edit || { text: '', who: '', place: lastPlace(), better: '', want: '', date: today() };
  $('#formTitle').textContent = edit ? '✏ 直す' : '今日の気づき';
  $('#fText').value = e.text; $('#fWho').value = e.who; $('#fPlace').value = e.place;
  $('#fBetter').value = e.better; $('#fWant').value = e.want; $('#fDate').value = e.date || today();
  $('#more').open = !!(edit && (e.better || e.want));
  $('#saveBtn').textContent = edit ? '直したものを残す' : '書いて残す';
  $('#cancelBtn').hidden = !edit; $('#delBtn').hidden = !edit;
  if (edit) kind = edit.kind;
  renderKinds();
  const uniq = (f) => [...new Set(db.items.map((i) => (i[f] || '').trim()).filter(Boolean))];
  $('#whoList').innerHTML = uniq('who').map((v) => `<option value="${esc(v)}">`).join('');
  $('#placeList').innerHTML = uniq('place').map((v) => `<option value="${esc(v)}">`).join('');
}
function lastPlace() {
  const s = [...db.items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return s.length ? s[0].place || '' : '';
}
function saveItem() {
  const v = {
    text: $('#fText').value.trim(), who: $('#fWho').value.trim(), place: $('#fPlace').value.trim(),
    better: $('#fBetter').value.trim(), want: $('#fWant').value.trim(), date: $('#fDate').value || today(), kind,
  };
  if (!v.text && !v.better && !v.want) { toast('何か1つ書いてください', true); $('#fText').focus(); return; }
  if (edit) {
    Object.assign(edit, v, { updatedAt: now() });
    toast('直しました');
  } else {
    db.items.push({ id: newId(), ...v, status: '', reply: '', device: db.device, createdAt: now(), updatedAt: now(), sentAt: '' });
    toast('書き残しました（この端末に保存）');
  }
  db.lastKind = kind;
  edit = null;
  save(); fillForm(); renderList();
}
function deleteItem() {
  if (!edit || !confirm('この気づきを消しますか？')) return;
  db.items = db.items.filter((i) => i.id !== edit.id);
  if (!db.deleted.includes(edit.id)) db.deleted.push(edit.id);
  edit = null; save(); fillForm(); renderList(); toast('消しました');
}

// ---------- 一覧 ----------
function renderList() {
  const q = $('#q').value.trim();
  const kf = $('#kindFilter').value;
  const items = db.items.filter((it) => {
    if (kf === '_want' && !it.want) return false;
    if (kf === '_reply' && !it.reply) return false;
    if (kf === '_unsent' && it.sentAt && it.sentAt >= it.updatedAt) return false;
    if (kf && !kf.startsWith('_') && it.kind !== kf) return false;
    if (q && !q.split(/\s+/).every((w) => [it.text, it.who, it.place, it.better, it.want, it.kind, it.reply].join(' ').includes(w))) return false;
    return true;
  }).sort((a, b) => ((b.date || '') + (b.createdAt || '')).localeCompare((a.date || '') + (a.createdAt || '')));
  $('#count').textContent = `${items.length}件／全部で${db.items.length}件`;
  if (!items.length) {
    $('#list').innerHTML = `<li class="empty">${db.items.length ? '当てはまるものがありません' : 'まだ何も書いていません。上に1行書いてみてください。'}</li>`;
    return;
  }
  let html = '', day = '';
  for (const it of items) {
    if (it.date !== day) {
      day = it.date;
      const d = new Date(day + 'T00:00');
      html += `<li class="day">${isNaN(d) ? '日付なし' : `${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`}</li>`;
    }
    const unsent = !it.sentAt || it.sentAt < it.updatedAt;
    const st = it.status === 'アプリに入れた' ? '<span class="tag ok">アプリに入れた</span>' : it.status === '今はいらない' ? '<span class="tag gray">今はいらない</span>' : '';
    html += `<li class="item${it.status ? ' done' : ''}" data-id="${esc(it.id)}">
      <div class="meta"><span class="tag">${esc(it.kind)}</span>${it.who ? `<span>🗣${esc(it.who)}</span>` : ''}${it.place ? `<span>📍${esc(it.place)}</span>` : ''}${st}${unsent ? '<span class="dot" title="まだPCへ送っていない">●</span>' : ''}</div>
      ${it.text ? `<div class="body">${esc(it.text)}</div>` : ''}
      ${it.better ? `<div class="better">👍 こうしたら良くなった：${esc(it.better)}</div>` : ''}
      ${it.want ? `<div class="want">💡 アプリに欲しい：${esc(it.want)}</div>` : ''}
      ${it.reply ? `<div class="reply">🛠 ${esc(it.reply)}</div>` : ''}
    </li>`;
  }
  $('#list').innerHTML = html;
  $('#list').querySelectorAll('.item').forEach((li) => {
    li.onclick = () => {
      edit = db.items.find((i) => i.id === li.dataset.id) || null;
      fillForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  });
  updateStatus();
}
function updateStatus() {
  const unsent = db.items.filter((i) => !i.sentAt || i.sentAt < i.updatedAt).length;
  $('#status').textContent = unsent ? `PCへ まだ送っていない ${unsent}件` : (db.items.length ? '全部PCへ送りました' : '');
}

// ---------- PCへ送る ----------
async function sendToPc() {
  if (!db.items.length && !db.deleted.length) { toast('まだ何も書いていません', true); return; }
  const dev = (db.device || '端末').replace(/[\\/:*?"<>|]/g, '');
  const name = `気づき_${dev}_${stamp()}.json`;
  const body = JSON.stringify({ kind: 'kizuki-export', v: 1, device: db.device, exportedAt: now(), items: db.items, deleted: db.deleted }, null, 1);
  const file = new File([body], name, { type: 'application/json' });
  const mark = () => { const t = now(); db.items.forEach((i) => { i.sentAt = t; }); save(); renderList(); };
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      mark(); toast('送りました（保存先を確かめてください）');
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') { toast('取り消しました'); return; }
  }
  // 共有が使えないとき：ファイルとして保存
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  mark(); toast('ファイルにしました。Dropbox の「スマホから」に入れてください');
}

// ---------- PCからの返事を読む ----------
async function readReply(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { toast('読めないファイルでした', true); return; }
  if (!d || !Array.isArray(d.items)) { toast('気づき帳のファイルではありません', true); return; }
  let upd = 0, add = 0;
  for (const p of d.items) {
    if (!p.id || db.deleted.includes(p.id)) continue;
    const mine = db.items.find((i) => i.id === p.id);
    if (mine) {
      if ((p.reply || '') !== (mine.reply || '') || (p.status || '') !== (mine.status || '')) { mine.reply = p.reply || ''; mine.status = p.status || ''; upd++; }
    } else {
      // 他の端末（iPad など）やPCで書いたもの
      db.items.push({ id: p.id, date: p.date || '', place: p.place || '', who: p.who || '', kind: KINDS.includes(p.kind) ? p.kind : ({ 'そのほか': 'その他', '人・やりとり': '人・やり取り' }[p.kind] || 'その他'),
        text: p.text || '', better: p.better || '', want: p.want || '', status: p.status || '', reply: p.reply || '',
        device: p.device || 'PC', createdAt: p.createdAt || now(), updatedAt: p.updatedAt || p.createdAt || now(), sentAt: now() });
      add++;
    }
  }
  save(); renderList();
  toast(`返事 ${upd}件・他の端末で書いたもの ${add}件 を入れました`);
}

// ---------- メニュー ----------
function openSheet() {
  $('#devName').value = db.device;
  $('#sheet').hidden = false;
  const info = $('#storeInfo');
  info.textContent = `この端末に ${db.items.length}件 保存しています。`;
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().then((ok) => { if (!ok) info.textContent += '（ホーム画面に追加して使うと、消えにくくなります）'; }).catch(() => {});
  }
}

function init() {
  $('#kindFilter').innerHTML = '<option value="">種類：全部</option><option value="_unsent">まだ送っていない</option><option value="_want">アプリに欲しいこと</option><option value="_reply">返事のあるもの</option>'
    + KINDS.map((k) => `<option>${esc(k)}</option>`).join('');
  $('#saveBtn').onclick = saveItem;
  $('#cancelBtn').onclick = () => { edit = null; fillForm(); };
  $('#delBtn').onclick = deleteItem;
  $('#q').oninput = renderList;
  $('#kindFilter').onchange = renderList;
  $('#menuBtn').onclick = openSheet;
  $('#closeSheet').onclick = () => { $('#sheet').hidden = true; };
  $('#sheet').onclick = (e) => { if (e.target.id === 'sheet') $('#sheet').hidden = true; };
  $('#devName').onchange = (e) => { db.device = e.target.value.trim(); save(); };
  $('#sendBtn').onclick = sendToPc;
  $('#replyBtn').onclick = () => $('#replyFile').click();
  $('#replyFile').onchange = (e) => { const f = e.target.files[0]; if (f) readReply(f); e.target.value = ''; $('#sheet').hidden = true; };
  fillForm(); renderList();
  if (!db.device) {
    db.device = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : '端末';
    save();
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
  }
}
init();
