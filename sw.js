
const prefix='personald-shell:'+self.registration.scope+':';
const cacheName=prefix+'d1a7fd8c5cf40780';
const assets=["./app.js","./cities.js","./editor.js","./history.js","./holidays.js","./icons/192.png","./icons/512.png","./index.html","./manifest.json","./model.js","./style.css","./sync.js","./views.js"];
const urls=new Set(assets.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(assets.map(url=>new Request(new URL(url,self.registration.scope),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const older=(await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==cacheName);
  await Promise.all(older.map(key=>caches.delete(key)));
  await self.clients.claim();
  if(older.length){
    for(const client of await self.clients.matchAll({type:'window'})){
      if(client.url.startsWith(self.registration.scope))client.navigate(client.url).catch(()=>{});
    }
  }
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return;
  const url=req.mode==='navigate'?new URL('./index.html',self.registration.scope).href:req.url;
  if(urls.has(url))event.respondWith(caches.open(cacheName).then(async cache=>await cache.match(url)||fetch(req)));
});
