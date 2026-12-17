import {chromium} from 'playwright';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus} from './inventory.mjs';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
await mkdir(out,{recursive:true});
const app=o.url||'http://127.0.0.1:3098/index.html',browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
const results=o.resume==="yes"?await readFile(resolve(out,"timings.json"),"utf8").then(JSON.parse).catch(()=>[]):[];
try{
 for(const id of o.ids.split(',')){
  const row=rows.find(r=>r.id===id);
  let context=await browser.newContext({viewport:{width:1500,height:900}}),page=await context.newPage();
  await page.goto(app);await page.waitForFunction(()=>window.__cadCoordinator);
  for(let i=0;i<Number(o.repeat);i++){
   if(results.some(r=>r.id===id&&r.i===i))continue;
   if(o.fresh==='yes'){await context.close();context=await browser.newContext({viewport:{width:1500,height:900}});page=await context.newPage();await page.goto(app);await page.waitForFunction(()=>window.__cadCoordinator);}
   const receipt={id,i,sourceSHA:row.sha256,sourceBytes:row.byteLength,version:row.version,pageMode:o.fresh==='yes'?'fresh-context':'reused-context'};
   try{
    const old=await page.evaluate(()=>window.__cadCoordinator.session.document?.id||null),start=performance.now();
    await page.locator('#hifi-input-pcf').setInputFiles(resolve(root,row.path));
    await page.waitForFunction(old=>{const s=window.__cadCoordinator.session;return s.dwgBinding&&s.document?.id!==old;},old,{timeout:60000});
    receipt.openMs=performance.now()-start;
    Object.assign(receipt,await page.evaluate(()=>{const s=window.__cadCoordinator.session;return {editorEntities:s.document.entityIndex.size,rootEntities:s.document.entities.length,nativeObjects:s.dwgBinding.inventory?.objects.length,primitives:s.renderModel.primitives.length};}));
    await page.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());
    const button=page.getByRole('button',{name:'Encode DWG'}),save=performance.now();await button.click();
    await button.waitFor({state:'visible'});await page.waitForFunction(()=>[...document.querySelectorAll('dialog[open] button')].some(b=>b.textContent==='Encode DWG'&&!b.disabled),null,{timeout:60000});
    receipt.saveAttemptMs=performance.now()-save;receipt.note=await page.locator('dialog[open] p').innerText();receipt.binaryPrepared=await page.getByRole('button',{name:'Download unverified DWG copy'}).isVisible();
    receipt.status=receipt.binaryPrepared?'PARTIAL_BINARY':'SAVE_NOT_PRODUCED';
    await page.getByRole('button',{name:'Cancel'}).click();
   }catch(error){receipt.status='FAIL';receipt.reason=error.message;await page.goto(app);await page.waitForFunction(()=>window.__cadCoordinator);}
   results.push(receipt);await writeFile(resolve(out,'timings.json'),JSON.stringify(results,null,2));console.log(id,i,receipt.status,receipt.openMs,receipt.saveAttemptMs);
  }
  await context.close();
 }
}finally{await browser.close();}
