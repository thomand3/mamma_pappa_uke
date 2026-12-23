const CACHE = 'ukeklar-v3';
const ASSETS = ['./','./index.html','./manifest.json','./ukeklar-sync.js','./ukeklar-192.png','./ukeklar-512.png'];
const scope = new URL(self.registration.scope);
const assetURLs = new Set(ASSETS.map(path=>new URL(path,scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ASSETS.map(path=>new Request(new URL(path,scope),{cache:'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k=>k!==CACHE&&(k==='mamma-pappauke-v1'||k.startsWith('ukeklar-'))).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req=event.request, url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==scope.origin)return;
  if(req.mode==='navigate'&&(url.pathname===scope.pathname||url.pathname===scope.pathname+'index.html')){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      try{
        const response=await fetch(req,{cache:'no-cache'});
        if(response.ok)await cache.put(new URL('./index.html',scope),response.clone());
        return response;
      }catch(e){
        return (await cache.match(new URL('./index.html',scope)))||Response.error();
      }
    })());
    return;
  }
  if(assetURLs.has(url.href)){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      const cached=await cache.match(req);
      if(cached)return cached;
      const response=await fetch(req);
      if(response.ok)await cache.put(req,response.clone());
      return response;
    })());
  }
});

