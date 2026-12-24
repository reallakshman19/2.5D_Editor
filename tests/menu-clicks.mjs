// A person opens a menu before using a button inside it. After throughMenus() Playwright does the
// same: when the target sits in a closed menu or a closed <details>, its opener is clicked first,
// with a real click. On a narrow screen the tools and the inspector are such a menu too. A target that is hidden for another reason still fails as before.
// The browser's own file dialogs cannot be answered from a test, so saving is a download here, as
// in browsers without them; newContext({filePickers:true}) keeps them.
const noFilePickers=()=>{delete window.showOpenFilePicker;delete window.showSaveFilePicker;};
const ACTIONS=['click','dblclick','hover','check','uncheck','setChecked','selectOption','fill','press','focus'];
const patched=new WeakSet();
async function openPath(frame,selector,click){
 const find=s=>frame.locator(s).evaluateAll(els=>{
  if(!els.length||els.some(e=>e.checkVisibility()))return null;
  const out=[];for(let e=els[0];e;e=e.parentElement){
   if(e.matches('[popover]:not(:popover-open)')){const by=document.querySelector(`[popovertarget="${e.id}"]`);if(by?.id)out.unshift('#'+by.id);else if(by)out.unshift(`[popovertarget="${e.id}"]`);}
   if(e.id&&!e.checkVisibility()){const by=document.querySelector(`#hifi-mobile-rail-controls [aria-controls="${e.id}"]`);if(by?.checkVisibility())out.unshift(`#hifi-mobile-rail-controls [aria-controls="${e.id}"]`);}
   const closed=e.parentElement?.closest('details:not([open])');if(closed&&e.parentElement===closed&&e.localName!=='summary'){closed.dataset.testOpens||=String(Math.random()).slice(2);out.unshift(`details[data-test-opens="${closed.dataset.testOpens}"]>summary`);}
  }
  return out;
 }).catch(()=>null);
 let path=await find(selector);
 // Roles leave out what is hidden, so ask again with the hidden ones included.
 if(!path&&selector.includes('internal:role=')&&!await frame.locator(selector).count().catch(()=>1))path=await find(selector.replace(/(internal:role=[a-z]+)/g,'$1[include-hidden=true]'));
 for(const opener of path||[])if(await frame.locator(opener).first().isVisible())await click.call(frame,opener,{timeout:5000});
}
function patchFrame(frame){
 const proto=Object.getPrototypeOf(frame);if(patched.has(proto))return;patched.add(proto);const click=proto.click;
 const first=frame.locator('html'),locator=Object.getPrototypeOf(first),scroll=locator.scrollIntoViewIfNeeded;
 locator.scrollIntoViewIfNeeded=async function(...rest){await openPath(this._frame,this._selector,click);return scroll.apply(this,rest);};
 for(const name of ACTIONS){const run=proto[name];if(run)proto[name]=async function(selector,...rest){await openPath(this,selector,click);return run.call(this,selector,...rest);};}
}
/** Takes a page (await it), or a browser type such as chromium before launch(), which it returns. */
export function throughMenus(target){
 if(target.mainFrame){patchFrame(target.mainFrame());return target.addInitScript(noFilePickers);}
 const proto=Object.getPrototypeOf(target);if(patched.has(proto))return target;patched.add(proto);
 for(const name of ['launch','launchPersistentContext']){const run=proto[name];if(!run)continue;proto[name]=async function(...args){
  const browser=await run.apply(this,args),context=browser.newContext?Object.getPrototypeOf(browser):null;
  if(context&&!patched.has(context)){patched.add(context);const open=context.newContext;context.newContext=async function({filePickers,...options}={}){const c=await open.call(this,options);if(!filePickers)await c.addInitScript(noFilePickers);c.on('page',page=>patchFrame(page.mainFrame()));return c;};}
  return browser;};}
 return target;
}
