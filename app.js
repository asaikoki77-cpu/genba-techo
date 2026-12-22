'use strict';
// 現場手帖（気づき帳のスマホ版）：電波がなくても書ける。書いたものはこの端末の中（ブラウザの保存場所）に残る。
// PCへは「PCへ送る」でファイルにして Dropbox に保存 → PCの完成図書アプリが取り込む。

const KEY = 'kizuki.v1';
const STORY = ['project', 'decision', 'result', 'struggle', 'next', 'scene', 'words']; // 昔の話（PCでまとめたもの。スマホでは見るだけ）
const stars = (n) => '★'.repeat(+n || 0) + '☆'.repeat(3 - (+n || 0));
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
    return { items, deleted: d.deleted || [], device: d.device || '', lastKind: OLD[d.lastKind] || d.lastKind || '', tab: d.tab || 'todo' };
  } catch (e) { return { items: [], deleted: [], device: '', lastKind: '', tab: 'todo' }; }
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
function toast(msg, err, undo) {
  const t = $('#toast'); $('#toastMsg').textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  const u = $('#toastUndo'); u.hidden = !undo;
  u.onclick = () => { t.hidden = true; if (undo) undo(); };
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, err ? 6000 : undo ? 5000 : 2500);
}

// ---------- 写真（端末の中の写真箱 IndexedDB に入れる。文字の帳面とは別。電波なしで撮れる） ----------
// 1枚：{ id, name, itemId, orig(Blob), marked(Blob|null), shapes[], w, h, createdAt, updatedAt, sentAt }
// name は PC で保存するときのファイル名（日付_番号.jpg）。書き込み（丸・矢印など）は shapes に残して、あとから直せる。
const PHOTO_MAX = 1600;   // 長い辺をこの大きさにちぢめて保存する（1枚 200〜400KB くらい）
let photoDb = null;
function idb() {
  if (photoDb) return photoDb;
  photoDb = new Promise((res, rej) => {
    const r = indexedDB.open('genba-techo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return photoDb;
}
async function pTx(mode, fn) {
  const d = await idb();
  return new Promise((res, rej) => {
    const tx = d.transaction('photos', mode), st = tx.objectStore('photos');
    let out;
    const q = fn(st);
    if (q) q.onsuccess = () => { out = q.result; };
    tx.oncomplete = () => res(out);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error || new Error('保存できませんでした'));
  });
}
const pGet = (id) => pTx('readonly', (s) => s.get(id));
const pPut = (rec) => pTx('readwrite', (s) => s.put(rec));
const pDel = (id) => pTx('readwrite', (s) => s.delete(id));
const pAll = () => pTx('readonly', (s) => s.getAll());
const photoUrls = new Map(); // id → 画面に出すための一時的な URL
async function photoUrl(id, fresh) {
  if (photoUrls.has(id) && !fresh) return photoUrls.get(id);
  const rec = await pGet(id);
  if (!rec) return '';
  if (photoUrls.has(id)) URL.revokeObjectURL(photoUrls.get(id));
  const u = URL.createObjectURL(rec.marked || rec.orig);
  photoUrls.set(id, u);
  return u;
}
function loadImg(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('写真を読めませんでした')); im.src = src; });
}
function canvasBlob(cv, q) {
  return new Promise((res) => cv.toBlob((b) => res(b), 'image/jpeg', q));
}
async function shrinkPhoto(file) {
  const u = URL.createObjectURL(file);
  try {
    const im = await loadImg(u);
    const k = Math.min(1, PHOTO_MAX / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(im, 0, 0, w, h);
    return { blob: await canvasBlob(cv, 0.82), w, h };
  } finally { URL.revokeObjectURL(u); }
}
let formPhotos = [];      // 今書いている（直している）気づきの写真
let formNewPhotos = [];   // この書き込みの間に撮った写真（やめたら消す）
async function addPhotos(files) {
  let n = 0;
  for (const f of files) {
    try {
      const { blob, w, h } = await shrinkPhoto(f);
      const id = newId();
      await pPut({ id, name: `${today().replace(/-/g, '')}_${id.slice(0, 8)}.jpg`, itemId: edit ? edit.id : '', orig: blob, marked: null, shapes: [], w, h, createdAt: now(), updatedAt: now(), sentAt: '' });
      formPhotos.push(id); formNewPhotos.push(id); n++;
    } catch (e) { toast(`写真を入れられませんでした（${e.message || e}）`, true); }
  }
  renderFormPhotos();
  if (n === 1) openMarker(formPhotos[formPhotos.length - 1]); // 1枚ならそのまま書き込み画面へ
  else if (n) toast(`写真を${n}枚つけました。写真を押すと、丸や矢印を書き込めます`);
}
async function renderFormPhotos() {
  const box = $('#fPhotos');
  if (!formPhotos.length) { box.innerHTML = ''; return; }
  box.innerHTML = formPhotos.map((id) => `<div class="ph" data-pid="${esc(id)}"><img alt=""><button type="button" class="ph-x" data-px="${esc(id)}" aria-label="外す">×</button></div>`).join('')
    + '<div class="muted small ph-hint">写真を押すと、注意するところに丸・矢印・文字を書き込めます</div>';
  for (const el of box.querySelectorAll('.ph')) {
    el.querySelector('img').src = await photoUrl(el.dataset.pid);
    el.onclick = (e) => { if (!e.target.dataset.px) openMarker(el.dataset.pid); };
  }
  box.querySelectorAll('[data-px]').forEach((b) => { b.onclick = () => {
    if (!confirm('この写真を外しますか？')) return;
    formPhotos = formPhotos.filter((x) => x !== b.dataset.px); renderFormPhotos();
  }; });
}
async function dropPhotos(ids) { for (const id of ids) { try { await pDel(id); } catch (e) { /* 消せなくても先へ */ } if (photoUrls.has(id)) { URL.revokeObjectURL(photoUrls.get(id)); photoUrls.delete(id); } } }

// ---------- 写真に書き込む（丸・矢印・手書き・文字） ----------
const MK_COLORS = { '赤': '#e53935', '黄': '#ffd600', '白': '#ffffff' };
const mk = { id: '', rec: null, img: null, shapes: [], tool: 'circle', color: '赤', cur: null, k: 1, ox: 0, oy: 0 };
async function openMarker(id) {
  const rec = await pGet(id);
  if (!rec) return;
  const u = URL.createObjectURL(rec.orig);
  try { mk.img = await loadImg(u); } catch (e) { toast(e.message, true); return; }
  mk.url = u; mk.id = id; mk.rec = rec; mk.shapes = JSON.parse(JSON.stringify(rec.shapes || [])); mk.cur = null;
  $('#mk').hidden = false; document.body.classList.add('mk-open');
  mkTools(); mkFit();
}
function mkClose() {
  $('#mk').hidden = true; document.body.classList.remove('mk-open');
  if (mk.url) URL.revokeObjectURL(mk.url);
  mk.img = null; mk.rec = null;
}
function mkTools() {
  const T = [['circle', '⭕ 丸'], ['arrow', '➡ 矢印'], ['pen', '✏ 手書き'], ['text', '🔤 文字']];
  $('#mkTools').innerHTML = T.map(([k, l]) => `<button type="button" class="mk-b${mk.tool === k ? ' on' : ''}" data-tool="${k}">${l}</button>`).join('')
    + '<span class="mk-sep"></span>'
    + Object.entries(MK_COLORS).map(([n, c]) => `<button type="button" class="mk-c${mk.color === n ? ' on' : ''}" data-col="${n}" style="background:${c}" aria-label="${n}"></button>`).join('')
    + '<span class="mk-sep"></span><button type="button" class="mk-b" id="mkUndo">↶ 戻す</button><button type="button" class="mk-b" id="mkClear">全部消す</button>';
  $('#mkTools').querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => { mk.tool = b.dataset.tool; mkTools(); }; });
  $('#mkTools').querySelectorAll('[data-col]').forEach((b) => { b.onclick = () => { mk.color = b.dataset.col; mkTools(); }; });
  $('#mkUndo').onclick = () => { mk.shapes.pop(); mkDraw(); };
  $('#mkClear').onclick = () => { if (mk.shapes.length && confirm('書き込んだものを全部消しますか？')) { mk.shapes = []; mkDraw(); } };
}
function mkFit() {
  if (!mk.img) return;
  const st = $('#mkStage'), cv = $('#mkCanvas');
  const W = st.clientWidth, H = st.clientHeight, w = mk.rec.w, h = mk.rec.h;
  mk.k = Math.min(W / w, H / h);
  const dw = Math.round(w * mk.k), dh = Math.round(h * mk.k), dpr = window.devicePixelRatio || 1;
  cv.style.width = dw + 'px'; cv.style.height = dh + 'px';
  cv.width = Math.round(dw * dpr); cv.height = Math.round(dh * dpr);
  mkDraw();
}
function drawShapes(ctx, shapes, k, w, h) {
  const lw = Math.max(w, h) / 160 * k;
  for (const s of shapes) {
    const col = MK_COLORS[s.c] || s.c;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = lw * 0.8;
    if (s.t === 'circle') {
      const cx = (s.x1 + s.x2) / 2 * k, cy = (s.y1 + s.y2) / 2 * k, rx = Math.abs(s.x2 - s.x1) / 2 * k, ry = Math.abs(s.y2 - s.y1) / 2 * k;
      ctx.beginPath(); ctx.ellipse(cx, cy, Math.max(rx, lw), Math.max(ry, lw), 0, 0, Math.PI * 2); ctx.stroke();
    } else if (s.t === 'arrow') {
      const x1 = s.x1 * k, y1 = s.y1 * k, x2 = s.x2 * k, y2 = s.y2 * k, a = Math.atan2(y2 - y1, x2 - x1), hl = lw * 4.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - Math.cos(a) * hl * 0.6, y2 - Math.sin(a) * hl * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - hl * Math.cos(a - 0.45), y2 - hl * Math.sin(a - 0.45));
      ctx.lineTo(x2 - hl * Math.cos(a + 0.45), y2 - hl * Math.sin(a + 0.45));
      ctx.closePath(); ctx.fill();
    } else if (s.t === 'pen' && s.p.length) {
      ctx.beginPath(); ctx.moveTo(s.p[0][0] * k, s.p[0][1] * k);
      for (const [x, y] of s.p.slice(1)) ctx.lineTo(x * k, y * k);
      ctx.stroke();
    } else if (s.t === 'text') {
      const fs = Math.max(w, h) / 20 * k;
      ctx.font = `bold ${fs}px -apple-system, "Hiragino Sans", sans-serif`; ctx.textBaseline = 'middle';
      ctx.shadowBlur = 0;
      ctx.lineWidth = fs / 6; ctx.strokeStyle = s.c === '白' ? '#000' : '#fff';
      s.s.split('\n').forEach((line, i) => { ctx.strokeText(line, s.x * k, s.y * k + i * fs * 1.2); ctx.fillText(line, s.x * k, s.y * k + i * fs * 1.2); });
    }
    ctx.shadowBlur = 0;
  }
}
function mkDraw() {
  const cv = $('#mkCanvas'), ctx = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(mk.img, 0, 0, cv.width, cv.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawShapes(ctx, mk.cur ? [...mk.shapes, mk.cur] : mk.shapes, mk.k, mk.rec.w, mk.rec.h);
}
function mkPos(e) {
  const r = $('#mkCanvas').getBoundingClientRect();
  return [Math.max(0, Math.min(mk.rec.w, (e.clientX - r.left) / mk.k)), Math.max(0, Math.min(mk.rec.h, (e.clientY - r.top) / mk.k))];
}
function mkDown(e) {
  if (!mk.img) return;
  e.preventDefault();
  const [x, y] = mkPos(e);
  if (mk.tool === 'text') {
    const s = prompt('書く文字（例：ここ注意、配管あり、足場いらない）');
    if (s && s.trim()) { mk.shapes.push({ t: 'text', x, y, s: s.trim(), c: mk.color }); mkDraw(); }
    return;
  }
  $('#mkCanvas').setPointerCapture(e.pointerId);
  mk.cur = mk.tool === 'pen' ? { t: 'pen', p: [[x, y]], c: mk.color } : { t: mk.tool, x1: x, y1: y, x2: x, y2: y, c: mk.color };
  mkDraw();
}
function mkMove(e) {
  if (!mk.cur) return;
  e.preventDefault();
  const [x, y] = mkPos(e);
  if (mk.cur.t === 'pen') mk.cur.p.push([Math.round(x), Math.round(y)]); else { mk.cur.x2 = x; mk.cur.y2 = y; }
  mkDraw();
}
function mkUp() {
  if (!mk.cur) return;
  const c = mk.cur, min = Math.max(mk.rec.w, mk.rec.h) / 60;
  if (c.t === 'pen' ? c.p.length > 1 : Math.hypot(c.x2 - c.x1, c.y2 - c.y1) > min) mk.shapes.push(c);
  else if (c.t === 'circle') { const r = Math.max(mk.rec.w, mk.rec.h) / 14; mk.shapes.push({ ...c, x1: c.x1 - r, y1: c.y1 - r, x2: c.x1 + r, y2: c.y1 + r }); } // 軽く押しただけなら、決まった大きさの丸
  mk.cur = null; mkDraw();
}
async function mkDone() {
  const rec = mk.rec;
  if (!rec) return mkClose();
  rec.shapes = mk.shapes;
  if (mk.shapes.length) { // 書き込みを写真に焼きつけた版も作る（PCや書類ではこちらを使う）
    const cv = document.createElement('canvas'); cv.width = rec.w; cv.height = rec.h;
    const ctx = cv.getContext('2d'); ctx.drawImage(mk.img, 0, 0, rec.w, rec.h);
    drawShapes(ctx, mk.shapes, 1, rec.w, rec.h);
    rec.marked = await canvasBlob(cv, 0.85);
  } else rec.marked = null;
  rec.updatedAt = now();
  try { await pPut(rec); } catch (e) { toast('保存できませんでした（端末の空きが足りないかもしれません）', true); return; }
  await photoUrl(rec.id, true);
  mkClose(); renderFormPhotos(); renderList();
  toast(mk.shapes.length ? '書き込みました' : '書き込みなしにしました');
}

// ---------- 書く ----------
function renderKinds() {
  $('#kinds').innerHTML = KINDS.map((k) => `<button type="button" class="kind${k === kind ? ' on' : ''}" data-k="${esc(k)}">${esc(k)}</button>`).join('');
  $('#kinds').querySelectorAll('.kind').forEach((b) => { b.onclick = () => { kind = b.dataset.k; renderKinds(); }; });
}
function fillForm() {
  const e = edit || { text: '', who: '', place: lastPlace(), better: '', want: '', date: today(), todo: '', owner: '', due: '' };
  $('#formTitle').textContent = edit ? '✏ 直す' : '今日の気づき';
  $('#fText').value = e.text; $('#fWho').value = e.who; $('#fPlace').value = e.place;
  $('#fBetter').value = e.better; $('#fWant').value = e.want; $('#fDate').value = e.date || today();
  $('#fTodo').checked = !!e.todo; $('#fOwner').value = e.owner || ''; $('#fDue').value = e.due || ''; $('#fPri').checked = e.pri === '1';
  $('#todoRow').hidden = !e.todo;
  $('#more').open = !!(edit && (e.better || e.want));
  formPhotos = edit ? [...(edit.photos || [])] : []; formNewPhotos = [];
  renderFormPhotos();
  $('#saveBtn').textContent = edit ? '直したものを残す' : '書いて残す';
  $('#cancelBtn').hidden = !edit; $('#delBtn').hidden = !edit;
  if (edit) kind = edit.kind;
  renderKinds();
  const uniq = (f) => [...new Set(db.items.map((i) => (i[f] || '').trim()).filter(Boolean))];
  $('#whoList').innerHTML = uniq('who').map((v) => `<option value="${esc(v)}">`).join('');
  $('#placeList').innerHTML = uniq('place').map((v) => `<option value="${esc(v)}">`).join('');
  $('#ownerList').innerHTML = ['自分', ...uniq('owner').filter((v) => v !== '自分'), ...uniq('who')].filter((v, i, a) => a.indexOf(v) === i).map((v) => `<option value="${esc(v)}">`).join('');
}
function lastPlace() {
  const s = [...db.items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return s.length ? s[0].place || '' : '';
}
function saveItem() {
  const v = {
    text: $('#fText').value.trim(), who: $('#fWho').value.trim(), place: $('#fPlace').value.trim(),
    better: $('#fBetter').value.trim(), want: $('#fWant').value.trim(), date: $('#fDate').value || today(), kind,
    todo: $('#fTodo').checked ? '1' : '', owner: $('#fTodo').checked ? $('#fOwner').value.trim() : '', due: $('#fTodo').checked ? $('#fDue').value : '', pri: $('#fTodo').checked && $('#fPri').checked ? '1' : '',
  };
  if (!v.todo) v.done = '';
  if (!v.text && !v.better && !v.want && !formPhotos.length) { toast('何か1つ書くか、写真をつけてください', true); $('#fText').focus(); return; }
  if (!v.text && formPhotos.length) v.text = '（写真）';
  let it;
  if (edit) {
    const gone = (edit.photos || []).filter((x) => !formPhotos.includes(x));
    Object.assign(edit, v, { photos: [...formPhotos], updatedAt: now() });
    it = edit;
    dropPhotos(gone);
    toast('直しました');
  } else {
    it = { id: newId(), ...v, photos: [...formPhotos], status: '', reply: '', device: db.device, createdAt: now(), updatedAt: now(), sentAt: '' };
    db.items.push(it);
    toast(formPhotos.length ? `書き残しました（写真${formPhotos.length}枚。この端末に保存）` : '書き残しました（この端末に保存）');
  }
  for (const pid of formPhotos) pGet(pid).then((r) => { if (r && r.itemId !== it.id) { r.itemId = it.id; pPut(r); } }).catch(() => {});
  formNewPhotos = [];
  db.lastKind = kind;
  edit = null;
  save(); fillForm(); renderList(); goBack();
}
function deleteItem() {
  if (!edit || !confirm('この気づきを消しますか？')) return;
  db.items = db.items.filter((i) => i.id !== edit.id);
  dropPhotos([...(edit.photos || []), ...formNewPhotos]); formNewPhotos = [];
  if (!db.deleted.includes(edit.id)) db.deleted.push(edit.id);
  edit = null; save(); fillForm(); renderList(); toast('消しました'); goBack();
}

// ---------- 一覧 ----------
function storyCard(it) {
  return `<div class="story"><div class="st-head">📖 ${esc(it.project || '')}　<span class="stars">${stars(it.struggle)}</span></div>
    ${it.text ? `<div><b>起きたこと</b> ${esc(it.text)}</div>` : ''}
    ${it.decision ? `<div><b>判断</b> ${esc(it.decision)}</div>` : ''}
    ${it.result ? `<div><b>結果</b> ${esc(it.result)}</div>` : ''}
    ${it.next ? `<div class="st-next">👉 ${esc(it.next)}</div>` : ''}</div>`;
}
function renderList() {
  const q = $('#q').value.trim();
  const kf = $('#kindFilter').value;
  const items = db.items.filter((it) => {
    if (kf === '_want' && !it.want) return false;
    if (kf === '_reply' && !it.reply) return false;
    if (kf === '_unsent' && it.sentAt && it.sentAt >= it.updatedAt) return false;
    if (kf && !kf.startsWith('_') && it.kind !== kf) return false;
    if (q && !q.split(/\s+/).every((w) => [it.text, it.who, it.place, it.better, it.want, it.kind, it.reply].join(' ').includes(w))) return false;
    if (kf === '_photo' && !(it.photos || []).length) return false;
    if (kf === '_todo' && !(it.todo && !it.done)) return false;
    if (kf === '_story' && it.kind !== '昔の話') return false;
    return true;
  }).sort((a, b) => ((b.date || '') + (b.createdAt || '')).localeCompare((a.date || '') + (a.createdAt || '')));
  $('#count').textContent = `${items.length}件／全部で${db.items.length}件`;
  if (!items.length) {
    $('#list').innerHTML = `<li class="empty">${db.items.length ? '当てはまるものがありません' : 'まだ何も書いていません。上に1行書いてみてください。'}</li>`;
    updateStatus();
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
      ${it.todo ? todoLine(it) : ''}
      ${it.kind === '昔の話' ? storyCard(it) : it.text ? `<div class="body">${esc(it.text)}</div>` : ''}
      ${(it.photos || []).length ? `<div class="thumbs">${it.photos.map((pid) => `<img data-thumb="${esc(pid)}" alt="">`).join('')}</div>` : ''}
      ${it.better ? `<div class="better">👍 こうしたら良くなった：${esc(it.better)}</div>` : ''}
      ${it.want ? `<div class="want">💡 アプリに欲しい：${esc(it.want)}</div>` : ''}
      ${it.reply ? `<div class="reply">🛠 ${esc(it.reply)}</div>` : ''}
    </li>`;
  }
  $('#list').innerHTML = html;
  $('#list').querySelectorAll('[data-thumb]').forEach(async (im) => { im.src = await photoUrl(im.dataset.thumb).catch(() => ''); });
  $('#list').querySelectorAll('[data-done]').forEach((b) => { b.onclick = (e) => {
    e.stopPropagation();
    const it = db.items.find((i) => i.id === b.dataset.done);
    if (!it) return;
    it.done = it.done ? '' : today(); it.updatedAt = now(); save(); renderList();
    toast(it.done ? '済みにしました' : 'まだにもどしました');
  }; });
  $('#list').querySelectorAll('.item').forEach((li) => {
    li.onclick = () => {
      const pick = db.items.find((i) => i.id === li.dataset.id);
      if (pick && pick.kind === '昔の話') { toast('昔の話はPCで直します'); return; }
      edit = pick || null;
      fillForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  });
  updateStatus();
}
function todoLine(it) {
  const md = (d) => { const x = new Date(d + 'T00:00'); return isNaN(x) ? d : `${x.getMonth() + 1}/${x.getDate()}`; };
  const late = !it.done && it.due && it.due < today(), soon = !it.done && it.due && !late && it.due <= addDays(today(), 1);
  return `<div class="todo${it.done ? ' done' : late ? ' late' : soon ? ' soon' : ''}">📌 やること${it.owner ? `　担当：${esc(it.owner)}` : ''}${it.due ? `　期限：${md(it.due)}${late ? '（過ぎています）' : ''}` : ''}${it.done ? `　✔ 済み（${md(it.done)}）` : ''}
    <button type="button" class="todo-b" data-done="${esc(it.id)}">${it.done ? 'まだにもどす' : '済んだ'}</button></div>`;
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function updateStatus() {
  renderTodo();
  const unsent = db.items.filter((i) => !i.sentAt || i.sentAt < i.updatedAt).length;
  const todo = db.items.filter((i) => i.todo && !i.done), late = todo.filter((i) => i.due && i.due < today()).length;
  $('#status').textContent = [todo.length ? `やること${todo.length}${late ? `（切れ${late}）` : ''}` : '', unsent ? `未送信${unsent}` : (db.items.length ? '全部PCへ送りました' : '')].filter(Boolean).join('・');
}

// ---------- やること（黒板）：気づきの「やること」と同じもの。PCへもそのまま送られる ----------
const WD = '日月火水木金土';
let qaDue = '', tdOwner = '', tdPlace = '', backTo = '';
const weekEnd = () => addDays(today(), (6 - new Date().getDay() + 7) % 7);           // 今週の土曜
const nextWd = (n) => addDays(today(), (n - new Date().getDay() + 7) % 7);          // 次の○曜（今日を含む）
const friday = () => (new Date().getDay() === 6 ? addDays(today(), 6) : nextWd(5));
function bucket(it) {
  if (!it.due) return 'none';
  const t = today();
  if (it.due < t) return 'over';
  if (it.due === t) return 'today';
  if (it.due === addDays(t, 1)) return 'tmr';
  return it.due <= weekEnd() ? 'week' : 'later';
}
function dueText(d) {
  const t = today(), x = new Date(d + 'T00:00');
  if (d === t) return '今日';
  if (d === addDays(t, 1)) return '明日';
  const s = `${x.getMonth() + 1}/${x.getDate()}(${WD[x.getDay()]})`;
  if (d < t) { const n = Math.round((new Date(t + 'T00:00') - x) / 864e5); return `${s} ${n}日過ぎ`; }
  return s;
}
// 1行から期限・急ぎを読む（「明日」「金曜」「来週月曜」「12/10」「12月10日」「★」）
function parseLine(line) {
  const s = line.trim().replace(/^[・\-*●○◯□■]+\s*|^\d+[.)．）]\s*/, '');
  let due = '';
  const md = (m, d) => { const y = new Date().getFullYear(); let iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (iso < addDays(today(), -60)) iso = `${y + 1}${iso.slice(4)}`; return iso; };
  let m;
  if ((m = s.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/))) due = md(+m[1], +m[2]);
  else if (/明後日|あさって/.test(s)) due = addDays(today(), 2);
  else if (/明日/.test(s)) due = addDays(today(), 1);
  else if (/今日/.test(s)) due = today();
  else if ((m = s.match(/来週の?([月火水木金土日])曜/))) { const d = new Date().getDay(), mon = addDays(today(), ((8 - d) % 7) || 7); due = addDays(mon, (WD.indexOf(m[1]) + 6) % 7); }
  else if (/来週/.test(s)) { const d = new Date().getDay(); due = addDays(addDays(today(), ((8 - d) % 7) || 7), 4); }
  else if (/今週/.test(s)) due = friday();
  else if ((m = s.match(/([月火水木金土日])曜/))) due = nextWd(WD.indexOf(m[1]));
  const pri = /[★☆]|至急|急ぎ/.test(s) ? '1' : '';
  return { text: s.replace(/[★☆]\s*/g, '').trim(), due, pri };
}
function newTodo(text, due, pri, place, owner) {
  return { id: newId(), date: today(), kind: 'その他', text, who: '', place: place || '', better: '', want: '',
    todo: '1', owner: owner || '自分', due: due || '', pri: pri || '', done: '', photos: [], status: '', reply: '',
    device: db.device, createdAt: now(), updatedAt: now(), sentAt: '' };
}
const isMine = (it) => !it.owner || it.owner === '自分';
function tdRow(it) {
  const m = [];
  if (it.due) m.push(`<span class="d ${it.done ? '' : bucket(it)}">${esc(dueText(it.due))}</span>`);
  if (it.place) m.push(`<span>📍${esc(it.place)}</span>`);
  if (!isMine(it)) m.push(`<span>👤${esc(it.owner)}</span>`);
  if ((it.photos || []).length) m.push(`<span>📷${it.photos.length}</span>`);
  if (it.done) m.push(`<span>✔ ${esc(dueText(it.done).replace(/ .*/, ''))}</span>`);
  return `<div class="td-row${it.pri === '1' && !it.done ? ' p1' : ''}${it.done ? ' done' : ''}">
    <button type="button" class="td-chk" data-chk="${esc(it.id)}" aria-label="${it.done ? 'まだにもどす' : '済んだ'}"></button>
    <div class="td-body" data-open="${esc(it.id)}"><div class="td-t">${esc(it.text)}</div>${m.length ? `<div class="td-m">${m.join('')}</div>` : ''}</div></div>`;
}
function renderTodo() {
  const all = db.items.filter((i) => i.todo), open = all.filter((i) => !i.done);
  const uniq = (f) => [...new Set(db.items.map((i) => (i[f] || '').trim()).filter(Boolean))];
  $('#placeList').innerHTML = uniq('place').map((v) => `<option value="${esc(v)}">`).join('');
  $('#ownerList').innerHTML = ['自分', ...uniq('owner'), ...uniq('who')].filter((v, i, x) => x.indexOf(v) === i).map((v) => `<option value="${esc(v)}">`).join('');
  const n = (ks) => open.filter((i) => isMine(i) && ks.includes(bucket(i))).length;
  $('#nOver').textContent = n(['over']); $('#nToday').textContent = n(['over', 'today']); $('#nWeek').textContent = n(['over', 'today', 'tmr', 'week']);
  $('#tabTodo').textContent = `📌 やること${open.length ? ' ' + open.length : ''}`;
  const places = [...new Set(open.map((i) => (i.place || '').trim()).filter(Boolean))].sort();
  if (tdPlace && !places.includes(tdPlace)) tdPlace = '';
  const chip = (attr, v, label, on) => `<button type="button" class="chip${on ? ' on' : ''}" ${attr}="${esc(v)}">${esc(label)}</button>`;
  $('#tdFilter').innerHTML = [['', '全部'], ['me', '自分'], ['other', '人に頼んだ']].map(([v, l]) => chip('data-ow', v, l, tdOwner === v)).join('')
    + (places.length ? '<span class="sep"></span>' + places.map((p) => chip('data-pl', p, '📍' + p, tdPlace === p)).join('') : '');
  const list = open.filter((i) => (!tdOwner || (tdOwner === 'me') === isMine(i)) && (!tdPlace || i.place === tdPlace));
  const sortFn = (a, b) => (b.pri === '1') - (a.pri === '1') || (a.due || '9').localeCompare(b.due || '9') || (a.createdAt || '').localeCompare(b.createdAt || '');
  let html = '';
  for (const [k, l] of [['over', '期限切れ'], ['today', '今日'], ['tmr', '明日'], ['week', '今週'], ['later', '来週から'], ['none', '期限なし']]) {
    const g = list.filter((i) => bucket(i) === k).sort(sortFn);
    if (g.length) html += `<div class="grp ${k}">${l}<i>${g.length}</i></div>` + g.map(tdRow).join('');
  }
  $('#tdList').innerHTML = html || `<p class="empty">${all.length ? 'やることはありません 👍' : '上の欄に書いて「追加」'}</p>`;
  const done = all.filter((i) => i.done).sort((a, b) => (b.done || '').localeCompare(a.done || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  $('#tdDone').hidden = !done.length;
  $('#tdDoneSum').textContent = `済んだもの ${done.length}`;
  $('#tdDoneList').innerHTML = $('#tdDone').open ? done.slice(0, 50).map(tdRow).join('') : '';
}
function setTab(t) {
  db.tab = t === 'kizuki' ? 'kizuki' : 'todo'; save();
  $('#vTodo').hidden = db.tab !== 'todo'; $('#vKizuki').hidden = db.tab !== 'kizuki';
  document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === db.tab));
}
function goBack() { if (backTo) { const t = backTo; backTo = ''; setTab(t); } }
function setQaDue(v) { qaDue = v; $('#qaDate').value = ''; document.querySelectorAll('#qaDue .chip').forEach((c) => c.classList.toggle('on', c.dataset.due === v)); }
function toggleDone(id) {
  const it = db.items.find((i) => i.id === id);
  if (!it) return;
  const prev = { done: it.done, updatedAt: it.updatedAt };
  it.done = it.done ? '' : today(); it.updatedAt = now(); save(); renderList();
  toast(it.done ? `済み：${it.text}` : 'まだにもどしました', false, () => { Object.assign(it, prev); save(); renderList(); });
}
function initTodo() {
  $('#tabs').onclick = (e) => { const b = e.target.closest('.tab'); if (b) { backTo = ''; setTab(b.dataset.tab); window.scrollTo(0, 0); } };
  $('#qaDue').onclick = (e) => { const c = e.target.closest('.chip'); if (c) setQaDue(c.dataset.due); };
  $('#qaDate').onchange = () => { const v = $('#qaDate').value; document.querySelectorAll('#qaDue .chip').forEach((c) => c.classList.toggle('on', !v && c.dataset.due === qaDue)); };
  $('#qaPri').onclick = () => { const b = $('#qaPri'), on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); };
  $('#qaForm').onsubmit = (e) => {
    e.preventDefault();
    const p = parseLine($('#qaText').value);
    if (!p.text) { $('#qaText').focus(); return; }
    let due = $('#qaDate').value || (qaDue === '0' ? today() : qaDue === '1' ? addDays(today(), 1) : qaDue === 'fri' ? friday() : '') || p.due;
    const pri = $('#qaPri').getAttribute('aria-pressed') === 'true' ? '1' : p.pri;
    const it = newTodo(p.text, due, pri, $('#qaPlace').value.trim(), $('#qaOwner').value.trim());
    db.items.push(it); save(); renderList();
    $('#qaText').value = ''; setQaDue(''); $('#qaPri').setAttribute('aria-pressed', 'false'); $('#qaPri').classList.remove('on');
    toast('追加しました（この端末に保存）', false, () => { db.items = db.items.filter((i) => i.id !== it.id); save(); renderList(); });
  };
  $('#bulkBtn').onclick = () => {
    const lines = $('#bulkText').value.split(/\r?\n/).map(parseLine).filter((p) => p.text);
    if (!lines.length) { toast('1行に1件ずつ書いてください', true); return; }
    const pl = $('#qaPlace').value.trim(), ow = $('#qaOwner').value.trim();
    const ids = lines.map((p) => { const it = newTodo(p.text, p.due, p.pri, pl, ow); db.items.push(it); return it.id; });
    save(); renderList(); $('#bulkText').value = '';
    toast(`${ids.length}件入れました`, false, () => { db.items = db.items.filter((i) => !ids.includes(i.id)); save(); renderList(); });
  };
  const onList = (e) => {
    const c = e.target.closest('[data-chk]');
    if (c) { toggleDone(c.dataset.chk); return; }
    const o = e.target.closest('[data-open]');
    if (o) { edit = db.items.find((i) => i.id === o.dataset.open) || null; if (!edit) return; backTo = 'todo'; setTab('kizuki'); fillForm(); window.scrollTo(0, 0); }
  };
  $('#tdList').onclick = onList; $('#tdDoneList').onclick = onList;
  $('#tdDone').ontoggle = renderTodo;
  $('#tdFilter').onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    if (b.dataset.ow !== undefined) tdOwner = b.dataset.ow; else tdPlace = tdPlace === b.dataset.pl ? '' : b.dataset.pl;
    renderTodo();
  };
}

// ---------- PCへ送る ----------
async function sendToPc() {
  if (!db.items.length && !db.deleted.length) { toast('まだ何も書いていません', true); return; }
  const dev = (db.device || '端末').replace(/[\\/:*?"<>|]/g, '');
  const name = `気づき_${dev}_${stamp()}.json`;
  // 写真：まだ送っていないもの（書き込みを直したものも）だけを入れる。書き込みがあれば、書き込んだ版を送る
  let recs = [];
  try { recs = await pAll(); } catch (e) { recs = []; }
  const byId = new Map(recs.map((r) => [r.id, r]));
  const used = new Set(db.items.flatMap((i) => i.photos || []));
  const todo = recs.filter((r) => used.has(r.id) && (!r.sentAt || r.sentAt < r.updatedAt));
  const toB64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  const photos = [];
  for (const r of todo) photos.push({ id: r.id, name: r.name, itemId: r.itemId, marked: !!r.marked, updatedAt: r.updatedAt, data: await toB64(r.marked || r.orig) });
  const items = db.items.map((i) => ({ ...i, photos: (i.photos || []).map((pid) => (byId.get(pid) || {}).name).filter(Boolean) }));
  const body = JSON.stringify({ kind: 'kizuki-export', v: 1, device: db.device, exportedAt: now(), items, deleted: db.deleted, photos }, null, 1);
  const file = new File([body], name, { type: 'application/json' });
  const mark = async () => {
    const t = now(); db.items.forEach((i) => { i.sentAt = t; }); save();
    for (const r of todo) { r.sentAt = t; try { await pPut(r); } catch (e) { /* 次にまた送る */ } }
    renderList();
  };
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      await mark(); toast(photos.length ? `送りました（写真${photos.length}枚つき。保存先を確かめてください）` : '送りました（保存先を確かめてください）');
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') { toast('取り消しました'); return; }
  }
  // 共有が使えないとき：ファイルとして保存
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  await mark(); toast('ファイルにしました。Dropbox の「スマホから」に入れてください');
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
      let ch = false;
      if ((p.reply || '') !== (mine.reply || '') || (p.status || '') !== (mine.status || '')) { mine.reply = p.reply || ''; mine.status = p.status || ''; ch = true; }
      if ((p.updatedAt || '') > (mine.updatedAt || '')) { // PCで直したもの（済みにした・担当を変えた など）
        for (const k of ['date', 'place', 'who', 'text', 'better', 'want', 'todo', 'owner', 'due', 'done']) mine[k] = p[k] || '';
        if (KINDS.includes(p.kind) || p.kind === '昔の話') mine.kind = p.kind;
        for (const k of STORY) mine[k] = p[k] || '';
        mine.updatedAt = p.updatedAt; mine.sentAt = p.updatedAt; ch = true;
      }
      if (ch) upd++;
    } else {
      // 他の端末（iPad など）やPCで書いたもの
      db.items.push({ ...Object.fromEntries(STORY.map((k) => [k, p[k] || ''])), id: p.id, date: p.date || '', place: p.place || '', who: p.who || '', kind: KINDS.includes(p.kind) || p.kind === '昔の話' ? p.kind : ({ 'そのほか': 'その他', '人・やりとり': '人・やり取り' }[p.kind] || 'その他'),
        text: p.text || '', better: p.better || '', want: p.want || '', status: p.status || '', reply: p.reply || '',
        todo: p.todo || '', owner: p.owner || '', due: p.due || '', done: p.done || '', photos: [],
        device: p.device || 'PC', createdAt: p.createdAt || now(), updatedAt: p.updatedAt || p.createdAt || now(), sentAt: [now(), p.updatedAt || ''].sort().pop() });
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
  $('#kindFilter').innerHTML = '<option value="">種類：全部</option><option value="_todo">📌 まだのやること</option><option value="_story">📖 昔の話</option><option value="_unsent">まだ送っていない</option><option value="_want">アプリに欲しいこと</option><option value="_reply">返事のあるもの</option><option value="_photo">写真のあるもの</option>'
    + KINDS.map((k) => `<option>${esc(k)}</option>`).join('');
  $('#saveBtn').onclick = saveItem;
  $('#cancelBtn').onclick = () => { dropPhotos(formNewPhotos); edit = null; fillForm(); goBack(); };
  $('#fTodo').onchange = (e) => { $('#todoRow').hidden = !e.target.checked; if (e.target.checked && !$('#fOwner').value) $('#fOwner').value = '自分'; };
  $('#fPhotoIn').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) addPhotos(fs); };
  $('#mkCancel').onclick = mkClose;
  $('#mkDone').onclick = mkDone;
  const cv = $('#mkCanvas');
  cv.addEventListener('pointerdown', mkDown); cv.addEventListener('pointermove', mkMove);
  cv.addEventListener('pointerup', mkUp); cv.addEventListener('pointercancel', mkUp);
  window.addEventListener('resize', () => { if (!$('#mk').hidden) mkFit(); });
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
  initTodo();
  fillForm(); renderList(); setTab(db.tab || 'todo');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // 写真や書いたものを消されにくくする
  if (!db.device) {
    db.device = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : '端末';
    save();
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
  }
}
init();
