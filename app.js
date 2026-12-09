'use strict';
// 생각맵 보기 — ThinkWise .twdx 읽기 전용 뷰어 (파일은 기기 밖으로 나가지 않음)
const $ = s => document.querySelector(s);
const PT = 3.4;          // 글자 크기(pt) -> 맵 단위(0.1mm)
const U = 2.35;          // 씽크와이즈 100% 화면 1px -> 맵 단위 (씽크와이즈 23 화면 실측: 1445단위=615px)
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
    const segs = parseRuns(ta, title); // (2026-12-09) 글자 일부만 굵게·색깔 — 씽크와이즈 <attrs>
    title = title.replace(/\r\n/g, '\n').replace(/\r/g, '\n'); const rawLines = title.split('\n').length; title = title.replace(/\n+$/, '');
    const br = kid(el, 'branch');
    const n = {
      id: attr(el, 'id'), title, segs, rawLines, depth, parent, kids: [],
      bbox: nums(attr(el, 'bbox')), fillColor: attr(el, 'fillColor'), shape: +attr(el, 'topicShape'), rollUp: attr(el, 'isRollUp') === '1', bh: +attr(el, 'branchHeight') || 0,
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
  reflowStale(nodes);
  const ms = x.getElementsByTagName('mapstyle')[0], dc = x.getElementsByTagName('docconfig')[0];
  // 단계별 가지 굵기(맵 서식 textInfo branchLine, 화면 px 기준)
  const levels = ms ? [...ms.getElementsByTagName('textInfo')].map(t => ({ i: +attr(t, 'index'), line: +attr(t, 'branchLine') || 0 })).sort((a, b) => a.i - b.i).map(t => t.line) : [];
  // 씽크와이즈 화면 배경은 종이색(paperColor)이 먼저다(mapBackColor 는 그다음)
  return { nodes, roots: nodes.filter(n => !n.parent), levels, shadowShape: attr(ms, 'shadowShape') === '1', paper: col(attr(dc, 'paperColor')) || col(attr(ms, 'mapBackColor')) || '#ffffff' };
}

// (2026-12-09) 글자 일부 서식: <textattr><attrs><attr attrbegindex len fg bg font/>…<font index weight height …/></attrs>
// attrbegindex·len 은 따옴표를 뺀 제목 글자 위치(0부터). 글자 조각 목록 [{t, r}] 으로 바꿔 둔다(r 없으면 맵 기본 서식).
function parseRuns(ta, raw){
  const at = ta && kid(ta, 'attrs'); if (!at) return null;
  const fonts = {}, runs = [];
  for (const c of at.children) if (c.tagName === 'font') fonts[attr(c, 'index')] = { h: +attr(c, 'height') || 0, bold: +attr(c, 'weight') >= 600, italic: attr(c, 'italic') === '1', under: attr(c, 'underline') === '1', strike: attr(c, 'strikeout') === '1' };
  for (const c of at.children) if (c.tagName === 'attr') {
    const b = +attr(c, 'attrbegindex'), e = Math.min(raw.length, b + (+attr(c, 'len')));
    if (b >= 0 && e > b) runs.push({ b, e, fg: attr(c, 'fg'), bg: attr(c, 'bg'), f: fonts[attr(c, 'font')] || null });
  }
  if (!runs.length) return null;
  runs.sort((x, y) => x.b - y.b);
  const segs = []; let p = 0;
  const push = (t, r) => { t = t.replace(/\r\n/g, '\n').replace(/\r/g, '\n'); if (t) segs.push({ t, r }); };
  for (const r of runs) { const b = Math.max(r.b, p); if (b >= r.e) continue; push(raw.slice(p, b), null); push(raw.slice(b, r.e), r); p = r.e; }
  push(raw.slice(p), null);
  // 제목 끝 줄바꿈은 제목처럼 지움
  while (segs.length) { const s = segs[segs.length - 1]; s.t = s.t.replace(/\n+$/, ''); if (s.t) break; segs.pop(); }
  return segs;
}
// 글자 조각을 el 안에 그림(굵게·기울임·밑줄·취소선·글자색·바탕색·크기 비율)
function fillText(el, n, empty){
  if (!n.segs) { el.textContent = n.title || empty || ''; return; }
  const baseH = n.text && n.text.h, fill = col(n.fillColor);
  for (const s of n.segs) {
    if (!s.r) { el.appendChild(document.createTextNode(s.t)); continue; }
    const sp = document.createElement('span'), r = s.r, f = r.f; sp.textContent = s.t;
    const fg = col(r.fg); if (fg) sp.style.color = fg;
    const bg = col(r.bg); if (bg && bg !== '#ffffff' && bg !== doc.paper && bg !== fill) sp.style.backgroundColor = bg; // 흰 바탕·종이색은 '바탕 없음'
    if (f) { sp.style.fontWeight = f.bold ? 700 : 400; sp.style.fontStyle = f.italic ? 'italic' : 'normal';
      sp.style.textDecoration = [f.under ? 'underline' : '', f.strike ? 'line-through' : ''].join(' ').trim() || 'none';
      if (f.h && baseH && f.h !== baseH) sp.style.fontSize = (f.h / baseH) + 'em'; }
    el.appendChild(sp);
  }
}

// 씽크와이즈는 열 때 배치를 다시 계산한다. 파일에 저장된 상자 높이(lc)가 손 줄바꿈 줄 수보다 적으면(옛 배치),
// 그 상자를 모자란 줄만큼 키우고 그 아래의 모든 가지를 같은 만큼 내린다(씽크와이즈 화면과 같은 순서, 겹침 없음).
function reflowStale(nodes){
  const stale = nodes.filter(n => n.text && n.title.split('\n').length > (n.text.lc || 1)).sort((a, b) => a.bbox[3] - b.bbox[3]);
  for (const n of stale) {
    const lc = n.text.lc || 1, need = n.title.split('\n').length, perLine = (n.bbox[3] - n.bbox[1]) / lc, d = (need - lc) * perLine, edge = n.bbox[3];
    if (!(d > 0)) continue;
    for (const m of nodes) {
      if (m === n || m.bbox[1] < edge - 1) continue;
      m.bbox[1] += d; m.bbox[3] += d; if (m.text && m.text.o) m.text.o[1] += d;
      for (const i of m.icons) { i.s[1] += d; i.e[1] += d; }
      if (m.branch) m.branch.pts.forEach(p => { if (p[1] >= edge - 1) p[1] += d; });
    }
    n.bbox[3] += d; n.text.lc = need;
  }
  return stale.length;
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
// 시작(x0,y0)->끝(x1,y1) 곡선을 굵기 ws -> we 로 줄어드는 채운 모양으로. type 3 = 꺾은선, 그 밖 = 양 끝이 수평인 곡선
function taper(x0, y0, x1, y1, type, ws, we){
  const P = [], N = 24;
  if (type === 3) { const mx = x0 + (x1 - x0) * 0.5; [[x0, y0], [mx, y0], [mx, y1], [x1, y1]].forEach(p => P.push(p)); }
  else { const k = (x1 - x0) * 0.5; for (let i = 0; i <= N; i++) { const t = i / N, u = 1 - t;
    P.push([u*u*u*x0 + 3*u*u*t*(x0 + k) + 3*u*t*t*(x1 - k) + t*t*t*x1, u*u*u*y0 + 3*u*u*t*y0 + 3*u*t*t*y1 + t*t*t*y1]); } }
  const L = [], R = [], n = P.length;
  for (let i = 0; i < n; i++) { const a = P[Math.max(0, i - 1)], c = P[Math.min(n - 1, i + 1)]; let dx = c[0] - a[0], dy = c[1] - a[1]; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const w = (ws + (we - ws) * (i / (n - 1))) / 2; L.push([P[i][0] - dy * w, P[i][1] + dx * w]); R.push([P[i][0] + dy * w, P[i][1] - dx * w]); }
  return 'M' + L.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ' L' + R.reverse().map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ' Z';
}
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
  const fillLayer = document.createElement('div'); cv.appendChild(fillLayer);
  const hlLayer = document.createElement('div'); cv.appendChild(hlLayer);
  for (const n of doc.nodes) {
    n.el = null; if (!visible(n)) continue;
    const b = n.bbox;
    // 가지 선: 씽크와이즈가 저장한 시작점·끝점(부모 가운데 -> 자식 가운데)을 따라, 굵기가 줄어드는 채운 곡선으로 그림.
    // 시작 굵기 = 부모 단계의 branchLine, 끝 굵기 = 이 가지의 branchHeight (둘 다 100% 화면 px, U 를 곱해 맵 단위로)
    if (n.branch && n.parent) {
      const pb = n.parent.bbox, c = col(n.branch.c) || '#888';
      const indent = b[0] > pb[0] - 1 && b[0] < pb[2] - 1 && b[1] >= pb[3] - 1; // 부모 아래로 들여 쓴 가지
      if (indent) { // 들여쓰기: 부모 아래에서 내려와 자식으로 들어가는 가는 선(한 줄 └, 여러 줄 [)
        const vx = X(pb[0] + (b[0] - pb[0]) * 0.45), thin = U * 1.25, t = (b[0] - pb[0]) * 0.4; // 씽크와이즈 화면 실측 약 1.25px
        const multi = n.text && (n.text.lc > 1 || n.title.includes('\n'));
        const d = multi ? 'M' + vx + ' ' + Y(pb[3]) + ' V' + Y(b[3] - 4) + ' H' + (vx + t) + ' M' + vx + ' ' + Y(b[1] + 4) + ' H' + (vx + t)
                        : 'M' + vx + ' ' + Y(pb[3]) + ' V' + Y((b[1] + b[3]) / 2) + ' H' + X(b[0]);
        const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', c); path.setAttribute('stroke-width', thin); svg.appendChild(path);
      } else {
        // 저장된 점은 부모·자식 가운데 기준 — 높이(y)는 그대로 쓰고, 가로는 부모 가장자리 -> 자식 가장자리(뿌리는 가운데에서 시작)
        const pts = n.branch.pts.length >= 2 ? n.branch.pts : null, root = !n.parent.parent;
        const right = (b[0] + b[2]) / 2 >= (pb[0] + pb[2]) / 2;
        const sy = pts ? pts[0][1] : (pb[1] + pb[3]) / 2, ey = pts ? pts[pts.length - 1][1] : (b[1] + b[3]) / 2;
        const p0 = [root ? (pb[0] + pb[2]) / 2 : (right ? pb[2] : pb[0]), sy], p1 = [right ? b[0] : b[2], ey];
        const ws = (doc.levels[n.parent.depth] || doc.levels[doc.levels.length - 1] || 6) * U * (n.parent.depth ? 0.6 : 1), we = (n.bh || 5); // 시작 굵기(branchLine)는 100% 화면 px, 끝 굵기(branchHeight)는 지도 단위 — 씽크와이즈 화면 실측(t2 80%·t3 50%)
        const path = document.createElementNS(NS, 'path'); path.setAttribute('d', taper(X(p0[0]), Y(p0[1]), X(p1[0]), Y(p1[1]), n.branch.type, ws, we)); path.setAttribute('fill', c); svg.appendChild(path);
      }
    }
    // 바탕(글자 칸): 가지 선이 글자 뒤로 지나가는 부분을 종이색으로 가림(씽크와이즈와 같게)
    if ([5, 6].includes(n.shape)) { const fc = col(n.fillColor) || doc.paper; const f = document.createElement('div'); f.className = 'nfill';
      f.style.cssText = 'left:' + X(b[0]) + 'px;top:' + Y(b[1]) + 'px;width:' + (b[2] - b[0]) + 'px;height:' + (b[3] - b[1]) + 'px;background:' + fc; fillLayer.appendChild(f); }
    const el = document.createElement('div'); el.className = 'node'; n.el = el;
    el.style.cssText = 'left:' + X(b[0]) + 'px;top:' + Y(b[1]) + 'px;width:' + (b[2] - b[0]) + 'px;height:' + (b[3] - b[1]) + 'px';
    // 상자(모양 5·6 = 글자만, 그 밖 = 테두리 상자)
    if (![5, 6].includes(n.shape)) {
      const bx = document.createElement('div'); bx.className = 'box';
      const fc = col(n.fillColor) || (n.fill ? col(n.fill.c) : null), lc = n.line ? col(n.line.c) : null;
      bx.style.background = fc || 'transparent';
      if (lc) bx.style.border = Math.max(2, n.line.w * U * 0.55) + 'px solid ' + lc; // 테두리 굵기(100% 화면 px) -> 맵 단위
      bx.style.borderRadius = n.shape === 0 ? '0' : n.shape === 20 ? '40px' : '22px'; if (n.shape === 20 && doc.shadowShape) bx.style.boxShadow = '10px 10px 0 #00000030';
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
      const t = n.text, tx_ = document.createElement('div'); tx_.className = 'tx'; fillText(tx_, n);
      const fs = t.h * PT;
      const inside = t.o[0] >= b[0] - 1 && t.o[0] < b[2] && t.o[1] >= b[1] - 1 && t.o[1] < b[3]; // 저장된 글 위치가 상자 밖이면(옛 값) 상자 기준 기본 여백
      const padX = inside ? Math.max(0, t.o[0] - b[0]) : 9, padY = inside ? Math.max(0, t.o[1] - b[1]) : 2;
      const nl = n.rawLines || 1; // 손으로 넣은 줄 수(끝 줄바꿈의 빈 줄 포함 — 씽크와이즈 lc도 셈)
      const one = (t.lc || 1) === 1 && nl === 1; let w = Math.max(50, ((b[2] - b[0]) - padX) * (nl >= (t.lc || 1) ? 1.06 : 1) + 4); // 줄이 모두 손 줄바꿈이면 글꼴 폭 차이로 더 꺾이지 않게 6% 여유, 아니면 씽크와이즈가 잡은 글 칸 너비 그대로(+4)
      tx_.dataset.fs = fs; tx_.dataset.h = Math.max(20, (b[3] - b[1]) - padY * 1.2, n.title.split('\n').length > (t.lc || 1) ? 1e6 : 0); // 줄바꿈이 저장된 줄 수보다 많으면(옛 배치) 글자를 줄이지 않음 tx_.dataset.w = w; tx_.dataset.lc = t.lc || 1;
      const ctr = t.align === 2 || ![5, 6].includes(n.shape); // 상자 주제는 씽크와이즈처럼 가운데 정렬
      if (ctr) { w = Math.max(50, (b[2] - b[0]) - 2 * padX); tx_.dataset.w = w * 1.03; }
      tx_.style.cssText = 'left:' + padX + 'px;top:' + padY + 'px;width:' + w + 'px;font-size:' + fs + 'px;line-height:1.36;' + (one ? 'white-space:pre;' : '')
        + 'font-weight:' + (t.bold ? 700 : 400) + ';font-style:' + (t.italic ? 'italic' : 'normal') + ';color:' + (col(t.color) || '#000') + ';'
        + 'text-decoration:' + ([t.under ? 'underline' : '', t.strike ? 'line-through' : ''].join(' ').trim() || 'none') + ';'
        + 'text-align:' + (ctr ? 'center' : 'left') + ';z-index:2';
      el.appendChild(tx_);
    }
    if (n.kids.length) {
      const f = document.createElement('div'); f.className = 'fold' + (n.rollUp ? ' closed' : ''); f.textContent = n.rollUp ? '+' : '';
      f.style.color = col(n.kids[0].branch && n.kids[0].branch.c) || '#889'; f.style.setProperty('--pc', doc.paper);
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
    const Wd = +t.dataset.w;
    for (let i = 0; i < 12 && (t.scrollHeight > H * 1.05 || t.scrollWidth > Wd * 1.03) && fs > min; i++) { fs *= 0.96; t.style.fontSize = fs + 'px'; }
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
    const sp = document.createElement('span'); fillText(sp, n, ' ');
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
mapEl.addEventListener('pointerdown', e => { if (e.isPrimary) { ptrs.clear(); pinch = null; } /* (2026-12-07) 첫 손가락이면 남은 손가락 기록을 비움 — 놓친 pointerup 때문에 한 손가락 밀기가 확대·축소로 바뀌던 결함 */ ptrs.set(e.pointerId, [e.clientX, e.clientY]); dragMoved = false; last = [e.clientX, e.clientY];
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: scale }; } });
mapEl.addEventListener('pointermove', e => { if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  const r = mapEl.getBoundingClientRect();
  if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt(pinch.s * d / pinch.d / scale, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); dragMoved = true; }
  else if (ptrs.size === 1) { const dx = e.clientX - last[0], dy = e.clientY - last[1]; if (Math.abs(dx) + Math.abs(dy) > 2) dragMoved = true; tx += dx; ty += dy; last = [e.clientX, e.clientY]; apply(); } });
const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (ptrs.size === 1) last = [...ptrs.values()][0]; };
window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true); /* (2026-12-07) 잡는 단계(capture)에서 받음 — 접기 단추가 stopPropagation 해도 손가락 뗌을 놓치지 않음 */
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
// (2026-12-05) 기기 파일 열기 버튼·끌어놓기는 없앰 — 파일은 'Google Drive에서 열기'로만 연다(openFile 은 gdrive.js 가 씀)
window.addEventListener('resize', () => doc && view === 'map' && fit());
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
