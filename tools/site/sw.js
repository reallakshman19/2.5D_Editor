// Keeps the packed editor on the user's computer. tools/build-site.mjs adds SITE above.
const APP='editor-app-'+SITE.version,DATA='editor-data-'+SITE.data,HOME=new URL('./',self.registration.scope).href;
const at=name=>new URL(name,HOME).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(APP);
 // The query skips an older page still held between here and the server.
 const page=await fetch(at('index.html?v='+SITE.version),{cache:'no-store'});
 if(!page.ok||!(await page.clone().text()).includes(SITE.files.find(f=>/^a\/app-.*\.js$/.test(f))))throw Error('The new version is not complete yet');
 await cache.put(HOME,page);
 await Promise.all(SITE.files.map(async name=>{const url=at(name),named=/-[A-Z0-9]{8}\.js$/.test(name),known=named?await caches.match(url):null;
  const answer=known||await fetch(url,{cache:named?'default':'no-cache'});if(!answer.ok)throw Error('Missing '+name);await cache.put(url,answer);}));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(/^editor-(app|data)-/.test(name)&&name!==APP&&name!==DATA)await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{if(event.data==='use-new-version')self.skipWaiting();});
const isData=url=>/\/(data\/catalogue\/snapshot|runtime\/dwg\/generated)\//.test(url.pathname);
self.addEventListener('fetch',event=>{
 const {request}=event,url=new URL(request.url);
 if(request.method!=='GET'||!url.href.startsWith(HOME)||url.searchParams.has('fresh'))return;
 const home=request.mode==='navigate'&&(url.pathname===new URL(HOME).pathname||url.pathname===new URL('index.html',HOME).pathname);
 event.respondWith((async()=>{
  const app=await caches.open(APP),hit=await app.match(home?HOME:url.origin+url.pathname);if(hit)return hit;
  if(!isData(url))return fetch(request);
  const data=await caches.open(DATA),kept=await data.match(url.origin+url.pathname);if(kept)return kept;
  const answer=await fetch(request);if(answer.ok)event.waitUntil(data.put(url.origin+url.pathname,answer.clone()));return answer;
 })());
});
