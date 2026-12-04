'use strict';
// 생각맵 보기 — ThinkWise .twdx 읽기 전용 뷰어 (파일은 기기 밖으로 나가지 않음)
const $ = s => document.querySelector(s);
const PT = 3.4;          // 글자 크기(pt) -> 맵 단위(0.1mm)
let doc = null, view = 'map', scale = 0.3, tx = 0, ty = 0, hits = [], hitIdx = -1;

function toast(t, ms){ const m=$('#msg'); m.textContent=t; m.style.display='block'; clearTimeout(toast.t); toast.t=setTimeout(()=>m.style.display='none', ms||3000); }
function col(c){ if(!c || c.length<6) return null; return '#'+c.slice(0,6); }

// ---------- ZIP ----------
async function inflateRaw(u8){
  if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 압축 풀기를 지원하지 않습니다(iPadOS 16.4 이상 Safari 필요).');
  const ds = new DecompressionStream('deflate-raw');
  const buf = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}
async function readZip(ab){
  const u8 = new Uint8Array(ab), dv = new DataView(ab);
  if (u8.length < 22 || dv.getUint32(0, true) !== 0x04034b50) throw new Error('씽크와이즈 .twdx(압축 묶음) 파일이 아닙니다. 옛 .twd 형식이면 씽크와이즈에서 .twdx로 다시 저장해 주세요.');
  let e = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('파일 끝 목록을 찾지 못했습니다(파일이 잘렸을 수 있음).');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
  const td = new TextDecoder('utf-8');
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
    files[name] = { method, csize, lo };
    p += 46 + nl + xl + cl;
  }
  return {
    names: Object.keys(files),
    async get(name){
      const f = files[name]; if (!f) return null;
      const lnl = dv.getUint16(f.lo + 26, true), lxl = dv.getUint16(f.lo + 28, true);
      const d = u8.subarray(f.lo + 30 + lnl + lxl, f.lo + 30 + lnl + lxl + f.csize);
      if (f.method === 0) return d; if (f.method === 8) return inflateRaw(d);
      throw new Error('지원하지 않는 압축 방식: ' + f.method);
    }
  };
}

// ---------- map.xml ----------
const nums = s => (s || '').split(',').map(Number);
function attr(el, k){ return el ? el.getAttribute(k) : null; }
function kid(el, tag){ for (const c of el.children) if (c.tagName === tag) return c; return null; }
function parseMap(xml){
  const x = new DOMParser().parseFromString(xml, 'text/xml');
  if (x.getElementsByTagName('parsererror').length) throw new Error('맵 내용(map.xml)을 읽지 못했습니다.');
  const top = [...x.getElementsByTagName('item')].filter(i => i.parentElement.tagName !== 'item');
  const nodes = [];
  function walk(el, parent, depth){
    const fi = kid(el, 'fillInfo'), oi = kid(el, 'outlineInfo'), ta = kid(el, 'textattr');
    const ti = ta && kid(ta, 'textinfo'), fo = ti && kid(ti, 'font');
    let title = (kid(el, 'title') || {}).textContent || '';
    if (title.length >= 2 && title[0] === '"' && title[title.length - 1] === '"') title = title.slice(1, -1);
    title = title.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, '');
    const br = kid(el, 'branch');
    const n = {
      id: attr(el, 'id'), title, depth, parent, kids: [],
      bbox: nums(attr(el, 'bbox')), fillColor: attr(el, 'fillColor'), shape: +attr(el, 'topicShape'), rollUp: attr(el, 'isRollUp') === '1',
      fill: fi ? { c: attr(fi, 'color'), style: +attr(fi, 'style') } : null,
      line: oi ? { c: attr(oi, 'color'), w: +attr(oi, 'width'), mask: +attr(oi, 'mask') } : null,
      text: ta ? { o: nums(attr(ta, 'origin')), maxW: +attr(ta, 'maxWidth'), lc: +attr(ta, 'lc'), color: attr(ti, 'color'), align: +attr(ti, 'align'),
        face: attr(fo, 'face'), h: +attr(fo, 'height'), bold: +attr(fo, 'weight') >= 600, italic: attr(fo, 'italic') === '1', under: attr(fo, 'underline') === '1', strike: attr(fo, 'strikeout') === '1' } : null,
      branch: br ? { type: +attr(br, 'type'), c: attr(kid(br, 'fillInfo'), 'color') || attr(kid(br, 'outlineInfo'), 'color'), w: +attr(kid(br, 'outlineInfo'), 'width') || 3,
        pts: [...br.getElementsByTagName('point')].map(p => nums(attr(p, 'xy'))) } : null,
      icons: [...el.children].filter(c => c.tagName === 'icon').map(i => ({ s: nums(attr(i, 'spoint')), e: nums(attr(i, 'epoint')), media: attr(i, 'media'), align: +attr(i, 'align'), type: attr(i, 'type') })),
    };
    nodes.push(n); if (parent) parent.kids.push(n);
    for (const c of el.children) if (c.tagName === 'item') walk(c, n, depth + 1);
  }
  top.forEach(t => walk(t, null, 0));
  const ms = x.getElementsByTagName('mapstyle')[0], dc = x.getElementsByTagName('docconfig')[0];
  return { nodes, roots: nodes.filter(n => !n.parent), paper: col(attr(ms, 'mapBackColor')) || col(attr(dc, 'paperColor')) || '#ffffff' };
}

// ---------- 열기 ----------
async function openFile(file){
  try {
    toast('여는 중…', 20000);
    const zip = await readZip(await file.arrayBuffer());
    const mx = await zip.get('map.xml'); if (!mx) throw new Error('map.xml 이 없습니다 — 씽크와이즈 맵 파일이 아닌 것 같습니다.');
    const m = parseMap(new TextDecoder('utf-8').decode(mx));
    const urls = {};
    for (const nm of zip.names) if (nm.startsWith('media/') && !nm.endsWith('/')) {
      const ext = nm.split('.').pop().toLowerCase(), type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' }[ext] || 'application/octet-stream';
      urls[nm.slice(6)] = URL.createObjectURL(new Blob([await zip.get(nm)], { type }));
    }
    const mi = await zip.get('mapimage.jpg');
    if (doc) { Object.values(doc.urls).forEach(u => URL.revokeObjectURL(u)); if (doc.mapimg) URL.revokeObjectURL(doc.mapimg); }
    doc = Object.assign(m, { urls, name: file.name, mapimg: mi ? URL.createObjectURL(new Blob([mi], { type: 'image/jpeg' })) : null });
    $('#fname').textContent = file.name; $('#empty').style.display = 'none';
    renderMap(); renderOutline(); $('#mapimg').src = doc.mapimg || '';
    fit(); $('#q').value = ''; search(''); toast('열림: ' + doc.nodes.length + '개 가지', 1800);
    window.__twReady = { nodes: doc.nodes.length, icons: doc.nodes.reduce((a, n) => a + n.icons.length, 0) };
  } catch (e) { console.error(e); toast('열지 못했습니다: ' + e.message, 8000); window.__twError = String(e.message || e); }
}

// ---------- 맵 그리기 ----------
function visible(n){ for (let p = n.parent; p; p = p.parent) if (p.rollUp) return false; return true; }
function renderMap(){
  const cv = $('#canvas'); cv.innerHTML = ''; $('#map').style.background = doc.paper;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of doc.nodes) { const b = n.bbox; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    for (const i of n.icons) { x0 = Math.min(x0, i.s[0], i.e[0]); y0 = Math.min(y0, i.s[1], i.e[1]); x1 = Math.max(x1, i.s[0], i.e[0]); y1 = Math.max(y1, i.s[1], i.e[1]); } }
  const pad = 200; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  doc.ext = { x0, y0, w: x1 - x0, h: y1 - y0 };
  cv.style.width = doc.ext.w + 'px'; cv.style.height = doc.ext.h + 'px';
  const X = v => v - x0, Y = v => v - y0;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', doc.ext.w); svg.setAttribute('height', doc.ext.h); cv.appendChild(svg);
  const hlLayer = document.createElement('div'); cv.appendChild(hlLayer);
  for (const n of doc.nodes) {
    n.el = null; if (!visible(n)) continue;
    const b = n.bbox;
    // 가지 선: 부모 가장자리 가운데 -> 자식 가장자리(오른쪽 가지는 자식 왼쪽, 왼쪽 가지는 자식 오른쪽)
    if (n.branch && n.parent) {
      const pb = n.parent.bbox, c = col(n.branch.c) || '#888', w = Math.max(3, n.branch.w);
      const indent = b[0] > pb[0] - 1 && b[0] < pb[2] - 1 && b[1] >= pb[3] - 1; // 부모 아래로 들여 쓴 가지
      const right = indent || b[0] >= (pb[0] + pb[2]) / 2;
      const root = !n.parent.parent;
      const sx = root ? (pb[0] + pb[2]) / 2 : (right ? pb[2] : pb[0]), sy = root ? (pb[1] + pb[3]) / 2 : (pb[1] + pb[3]) / 2;
      const ex = right ? b[0] : b[2], ey = (b[1] + b[3]) / 2;
      const path = document.createElementNS(NS, 'path'); let d;
      if (indent) d = 'M' + X(pb[0] + 12) + ' ' + Y(pb[3]) + ' V' + Y(ey) + ' H' + X(ex);
      else if (n.branch.type === 0) d = 'M' + X(sx) + ' ' + Y(sy) + ' L' + X(ex) + ' ' + Y(ey);
      else if (n.branch.type === 3) { const mx = X(sx) + (X(ex) - X(sx)) * 0.5; d = 'M' + X(sx) + ' ' + Y(sy) + ' H' + mx + ' V' + Y(ey) + ' H' + X(ex); }
      else { const k = (X(ex) - X(sx)) * 0.5; d = 'M' + X(sx) + ' ' + Y(sy) + ' C' + (X(sx) + k) + ' ' + Y(sy) + ' ' + (X(ex) - k) + ' ' + Y(ey) + ' ' + X(ex) + ' ' + Y(ey); }
      path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', c); path.setAttribute('stroke-width', w); path.setAttribute('stroke-linecap', 'round');
      svg.appendChild(path);
      if (n.shape === 6 && b[3] - b[1] > 90) { // 여러 줄 글 왼쪽(오른쪽) 세로 괄호선
        const v = document.createElementNS(NS, 'path'), vx = X(ex), t = 16;
        v.setAttribute('d', 'M' + (vx + (right ? t : -t)) + ' ' + Y(b[1] + 8) + ' H' + vx + ' V' + Y(b[3] - 8) + ' H' + (vx + (right ? t : -t)));
        v.setAttribute('fill', 'none'); v.setAttribute('stroke', c); v.setAttribute('stroke-width', Math.max(2, w * 0.6)); svg.appendChild(v);
      }
    }
    const el = document.createElement('div'); el.className = 'node'; n.el = el;
    el.style.cssText = 'left:' + X(b[0]) + 'px;top:' + Y(b[1]) + 'px;width:' + (b[2] - b[0]) + 'px;height:' + (b[3] - b[1]) + 'px';
    // 상자(모양 5·6 = 글자만, 그 밖 = 테두리 상자)
    if (![5, 6].includes(n.shape)) {
      const bx = document.createElement('div'); bx.className = 'box';
      const fc = col(n.fillColor) || (n.fill ? col(n.fill.c) : null), lc = n.line ? col(n.line.c) : null;
      bx.style.background = fc || 'transparent';
      if (lc) bx.style.border = Math.max(2, n.line.w) + 'px solid ' + lc;
      bx.style.borderRadius = n.shape === 0 ? '0' : n.shape === 20 ? '40px' : '22px'; if (n.shape === 20) bx.style.boxShadow = '10px 10px 0 #00000030';
      el.appendChild(bx);
    }
    // 형광펜·그림
    for (const i of n.icons) {
      const u = doc.urls[i.media]; if (!u) continue;
      const im = document.createElement('img'); im.className = 'hl'; im.src = u; im.alt = '';
      im.style.cssText = 'left:' + X(Math.min(i.s[0], i.e[0])) + 'px;top:' + Y(Math.min(i.s[1], i.e[1])) + 'px;width:' + Math.abs(i.e[0] - i.s[0]) + 'px;height:' + Math.abs(i.e[1] - i.s[1]) + 'px';
      if (i.align === 16) hlLayer.appendChild(im); else { im.style.zIndex = 3; cv.appendChild(im); }
    }
    if (n.text) {
      const t = n.text, tx_ = document.createElement('div'); tx_.className = 'tx'; tx_.textContent = n.title;
      const fs = t.h * PT;
      const inside = t.o[0] >= b[0] - 1 && t.o[0] < b[2] && t.o[1] >= b[1] - 1 && t.o[1] < b[3]; // 저장된 글 위치가 상자 밖이면(옛 값) 상자 기준 기본 여백
      const padX = inside ? Math.max(0, t.o[0] - b[0]) : 9, padY = inside ? Math.max(0, t.o[1] - b[1]) : 2; tx_.dataset.fs = fs; tx_.dataset.h = Math.max(20, (b[3] - b[1]) - padY * 1.2); tx_.dataset.lc = t.lc || 1;
      tx_.style.cssText = 'left:' + padX + 'px;top:' + padY + 'px;width:' + Math.max(50, (b[2] - b[0]) - padX * 1.6) + 'px;font-size:' + fs + 'px;'
        + 'font-weight:' + (t.bold ? 700 : 400) + ';font-style:' + (t.italic ? 'italic' : 'normal') + ';color:' + (col(t.color) || '#000') + ';'
        + 'text-decoration:' + ([t.under ? 'underline' : '', t.strike ? 'line-through' : ''].join(' ').trim() || 'none') + ';'
        + 'text-align:' + (t.align === 4 ? 'left' : t.align === 2 ? 'center' : 'left') + ';z-index:2';
      el.appendChild(tx_);
    }
    if (n.kids.length) {
      const f = document.createElement('div'); f.className = 'fold'; f.textContent = n.rollUp ? '+' : '−';
      const rightSide = n.kids.length && n.kids[0].bbox[0] >= b[2] - 1;
      f.style.left = (rightSide ? b[2] - b[0] : 0) + 'px'; f.style.top = ((b[3] - b[1]) / 2) + 'px';
      f.addEventListener('pointerup', ev => { if (dragMoved) return; ev.stopPropagation(); n.rollUp = !n.rollUp; renderMap(); renderOutline(); applyHits(); });
      el.appendChild(f);
    }
    cv.appendChild(el);
  }
  fitText(); apply();
}
// 글자가 씽크와이즈가 잡아 둔 칸(높이)을 넘치면 조금씩 줄임(기기마다 글꼴 폭이 달라서)
function fitText(){
  for (const t of document.querySelectorAll('#canvas .tx')) {
    let fs = +t.dataset.fs; const H = +t.dataset.h, min = fs * 0.7;
    for (let i = 0; i < 12 && t.scrollHeight > H * 1.05 && fs > min; i++) { fs *= 0.96; t.style.fontSize = fs + 'px'; }
  }
}

// ---------- 목록 ----------
function renderOutline(){
  const box = $('#outline'); box.innerHTML = '';
  const mk = n => {
    const li = document.createElement('li'); if (n.rollUp) li.className = 'closed';
    const row = document.createElement('div'); row.className = 'row';
    const tw = document.createElement('span'); tw.className = 'tw'; tw.textContent = n.kids.length ? (n.rollUp ? '▶' : '▼') : '·';
    if (n.kids.length) tw.onclick = () => { n.rollUp = !n.rollUp; li.classList.toggle('closed', n.rollUp); tw.textContent = n.rollUp ? '▶' : '▼'; renderMap(); applyHits(); };
    const t = document.createElement('div'); t.className = 't';
    const hl = n.icons.find(i => i.align === 16 && doc.urls[i.media] && Math.abs(i.e[1] - i.s[1]) < 1.5 * (n.bbox[3] - n.bbox[1]));
    if (hl) { const bg = document.createElement('i'); bg.className = 'hlbg'; bg.style.backgroundImage = 'url(' + doc.urls[hl.media] + ')'; t.appendChild(bg); }
    const sp = document.createElement('span'); sp.textContent = n.title || ' ';
    if (n.text) { const s = n.text; sp.style.fontWeight = s.bold ? 700 : 400; sp.style.fontStyle = s.italic ? 'italic' : 'normal'; sp.style.color = col(s.color) || '#000';
      sp.style.textDecoration = [s.under ? 'underline' : '', s.strike ? 'line-through' : ''].join(' ').trim() || 'none';
      sp.style.fontSize = Math.max(13, Math.min(30, s.h * 1.25)) + 'px'; }
    const fc = ![5, 6].includes(n.shape) ? (col(n.fillColor) || (n.fill ? col(n.fill.c) : null)) : null;
    if (fc && fc !== '#ffffff' && fc !== '#fefefe') t.style.background = fc;
    if (n.line && ![5, 6].includes(n.shape)) t.style.border = '2px solid ' + (col(n.line.c) || '#888');
    t.appendChild(sp); row.append(tw, t); li.appendChild(row); n.oel = t;
    for (const i of n.icons) if (i.align !== 16 && doc.urls[i.media]) { const im = document.createElement('img'); im.className = 'pic'; im.src = doc.urls[i.media]; li.appendChild(im); }
    if (n.kids.length) { const ul = document.createElement('ul'); n.kids.forEach(k => ul.appendChild(mk(k))); li.appendChild(ul); }
    return li;
  };
  const ul = document.createElement('ul'); doc.roots.forEach(r => ul.appendChild(mk(r))); box.appendChild(ul);
}

// ---------- 확대·이동 ----------
function apply(){ $('#canvas').style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')'; }
function fit(){
  if (!doc) return; const r = $('#map').getBoundingClientRect();
  scale = Math.min(r.width / doc.ext.w, 1); if (doc.ext.h * scale < r.height) ty = (r.height - doc.ext.h * scale) / 2; else ty = 0;
  tx = (r.width - doc.ext.w * scale) / 2; apply();
}
function zoomAt(f, cx, cy){ const ns = Math.max(0.03, Math.min(3, scale * f)); tx = cx - (cx - tx) * ns / scale; ty = cy - (cy - ty) * ns / scale; scale = ns; apply(); }
const ptrs = new Map(); let pinch = null, dragMoved = false, last = null;
const mapEl = $('#map');
mapEl.addEventListener('pointerdown', e => { ptrs.set(e.pointerId, [e.clientX, e.clientY]); dragMoved = false; last = [e.clientX, e.clientY];
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: scale }; } });
mapEl.addEventListener('pointermove', e => { if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  const r = mapEl.getBoundingClientRect();
  if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt(pinch.s * d / pinch.d / scale, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); dragMoved = true; }
  else if (ptrs.size === 1) { const dx = e.clientX - last[0], dy = e.clientY - last[1]; if (Math.abs(dx) + Math.abs(dy) > 2) dragMoved = true; tx += dx; ty += dy; last = [e.clientX, e.clientY]; apply(); } });
const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (ptrs.size === 1) last = [...ptrs.values()][0]; };
mapEl.addEventListener('pointerup', up); mapEl.addEventListener('pointercancel', up);
mapEl.addEventListener('wheel', e => { e.preventDefault(); const r = mapEl.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top); else { tx -= e.deltaX; ty -= e.deltaY; apply(); } }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
$('#zin').onclick = () => { const r = mapEl.getBoundingClientRect(); zoomAt(1.4, r.width / 2, r.height / 2); };
$('#zout').onclick = () => { const r = mapEl.getBoundingClientRect(); zoomAt(1 / 1.4, r.width / 2, r.height / 2); };
$('#fit').onclick = fit;

// ---------- 찾기 ----------
function search(q){
  hits = []; hitIdx = -1; q = q.trim().toLowerCase();
  if (doc && q) for (const n of doc.nodes) if (n.title.toLowerCase().includes(q)) hits.push(n);
  if (hits.length) { for (const h of hits) for (let p = h.parent; p; p = p.parent) p.rollUp = false; renderMap(); renderOutline(); }
  applyHits(); $('#hits').textContent = q ? hits.length + '건' : '';
  if (hits.length) go(0);
}
function applyHits(){
  if (!doc) return; for (const n of doc.nodes) { n.el && n.el.classList.remove('hit', 'cur'); n.oel && n.oel.classList.remove('hit', 'cur'); }
  for (const h of hits) { h.el && h.el.classList.add('hit'); h.oel && h.oel.classList.add('hit'); }
  const c = hits[hitIdx]; if (c) { c.el && c.el.classList.add('cur'); c.oel && c.oel.classList.add('cur'); }
}
function go(i){
  if (!hits.length) return; hitIdx = (i + hits.length) % hits.length; applyHits(); const n = hits[hitIdx];
  if (view === 'map') { const r = mapEl.getBoundingClientRect(); if (scale < 0.25) scale = 0.35; const b = n.bbox;
    tx = r.width / 2 - ((b[0] + b[2]) / 2 - doc.ext.x0) * scale; ty = r.height / 2 - ((b[1] + b[3]) / 2 - doc.ext.y0) * scale; apply(); }
  else if (view === 'outline' && n.oel) n.oel.scrollIntoView({ block: 'center' });
}
let qt; $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => search(e.target.value), 250); });
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter') go(hitIdx + 1); });
$('#next').onclick = () => go(hitIdx + 1); $('#prev').onclick = () => go(hitIdx - 1);

// ---------- 보기 전환 ----------
document.querySelectorAll('#views button').forEach(b => b.onclick = () => {
  view = b.dataset.v; document.querySelectorAll('#views button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === view));
  if (view === 'image' && doc && !doc.mapimg) toast('이 파일에는 씽크와이즈가 저장한 그림이 없습니다.');
  if (hitIdx >= 0) go(hitIdx);
});
$('#file').addEventListener('change', e => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
window.addEventListener('resize', () => doc && view === 'map' && fit());
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
