// 앱 껍데기만 저장(파일 내용은 저장하지 않음) — 한 번 열면 인터넷 없이도 열림
const C='tw-viewer-v8', F=['./','index.html','style.css','app.js','gdrive.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:'reload'}))) /* 브라우저에 남은 옛 파일이 섞이지 않게 늘 새로 받음 */).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{ if(e.request.method!=='GET') return; if(new URL(e.request.url).origin!==self.location.origin) return; /* Google 스크립트·Drive는 저장하지 않음 */ e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))); });
