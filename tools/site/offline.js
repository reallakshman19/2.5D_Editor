// Runs only on the packed page: installs sw.js and offers a new version without forcing it.
(()=>{
 if(!('serviceWorker' in navigator))return;
 let asked=false;
 const offer=worker=>{
  if(document.getElementById('hifi-update-ready'))return;
  const bar=document.createElement('div');bar.id='hifi-update-ready';bar.setAttribute('role','status');
  bar.style.cssText='position:fixed;right:16px;bottom:44px;z-index:5000;display:flex;gap:8px;align-items:center;padding:10px 12px;border-radius:10px;background:#1e293b;color:#f1f5f9;border:1px solid #475569;font:13px Inter,system-ui,sans-serif;box-shadow:0 8px 24px #0006';
  const text=document.createElement('span');text.textContent='Update ready. Save your work, then reload.';
  const button=(label,run,main)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:5px 10px;border-radius:6px;cursor:pointer;font:inherit;border:1px solid #475569;'+(main?'background:#f59e0b;color:#111827':'background:transparent;color:inherit');b.onclick=run;return b;};
  bar.append(text,button('Reload',()=>{asked=true;worker.postMessage('use-new-version');},true),button('Later',()=>bar.remove()));document.body.append(bar);
 };
 // Leaving with unsaved work still raises the page's own warning.
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(asked){asked=false;location.reload();}});
 addEventListener('load',()=>setTimeout(async()=>{try{
  const known=Boolean(navigator.serviceWorker.controller),reg=await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});
  const watch=worker=>worker?.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)offer(worker);});
  if(reg.waiting&&known)offer(reg.waiting);watch(reg.installing);reg.addEventListener('updatefound',()=>watch(reg.installing));
 }catch(error){console.info('Offline copy unavailable:',error.message);}},1500));
})();
