const C="albion-flip-v29",SHELL=["./","index.html","app.js","items.json","manifest.webmanifest","icon-192.png","icon-512.png"];
// cache "reload"/"no-cache" : toujours redemander la dernière version à GitHub (sinon le cache navigateur garde l'ancienne ~10 min).
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(u.origin!==location.origin||e.request.method!=="GET")return;
  e.respondWith(fetch(e.request.url,{cache:"no-cache"}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)))});
