
const prefix='personald-shell:'+self.registration.scope+':';
const cacheName=prefix+'4104d7e1974650d3';
const assets=["./app.js","./editor.js","./icons/192.png","./icons/512.png","./index.html","./manifest.json","./model.js","./style.css","./sync.js","./views.js"];
const urls=new Set(assets.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(c=>c.addAll(assets))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
  const req=event.request;if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return;
  const url=req.mode==='navigate'?new URL('./index.html',self.registration.scope).href:req.url;
  if(urls.has(url))event.respondWith(caches.open(cacheName).then(async cache=>await cache.match(url)||fetch(req)));
});
