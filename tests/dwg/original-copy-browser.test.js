import {test,expect} from '@playwright/test';
import {throughMenus} from '../menu-clicks.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=process.env.DWG_CORPUS_ROOT,out=process.env.DWG_EVIDENCE||'reports/dwg-browser';
const manifest=JSON.parse(await fs.readFile(new URL('./corpus.json',import.meta.url),'utf8'));
test.beforeEach(({page})=>throughMenus(page));
test('30 authentic unchanged binary original copies through Save As',async({page})=>{
 test.setTimeout(420000);test.skip(!root,'Set actual source corpus root');
 await fs.mkdir(out,{recursive:true});
 await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);
 const records=[];
 for(const fixture of manifest.sources){
  const row={id:fixture.id,version:fixture.version};
  try{
   const file=path.resolve(root,fixture.path),bytes=await fs.readFile(file);row.sourceSHA=createHash('sha256').update(bytes).digest('hex');row.bytes=bytes.length;
   const old=await page.evaluate(()=>window.__cadCoordinator.session.document?.id||null);
   await page.locator('#hifi-input-pcf').setInputFiles(file);await page.waitForFunction(old=>{const s=window.__cadCoordinator.session;return s.dwgBinding&&s.document?.id!==old;},old,{timeout:60000});
   await page.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());
   await page.evaluate(()=>{if(!window.__dwgCapture){const real=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{window.__dwgOriginal=b;return real(b);};window.__dwgCapture=true;}window.__dwgOriginal=null;});
   await page.getByRole('button',{name:'Download Original (unchanged)'}).click();
   const exported=await page.evaluate(async()=>{const b=window.__dwgOriginal;if(!b)throw Error('Browser did not create original Blob');const a=await b.arrayBuffer(),hash=await crypto.subtle.digest('SHA-256',a);return {size:b.size,sha:[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join(''),prefix:new TextDecoder().decode(a.slice(0,6))};});
   row.exported=exported;expect(exported.sha).toBe(row.sourceSHA);expect(exported.size).toBe(row.bytes);expect(exported.prefix).toBe(fixture.version);row.status='PASS';
   await page.getByRole('button',{name:'Cancel'}).click();
  }catch(e){row.status='FAIL';row.reason=e.message;await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);}
  records.push(row);await fs.writeFile(path.join(out,'30-original-copy.json'),JSON.stringify(records,null,2));
 }
 expect(records.filter(r=>r.status==='PASS')).toHaveLength(30);
});
