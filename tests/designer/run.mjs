/**
 * The scripted designer: does whole jobs in the packed site with real mouse and keys, and counts them.
 *   node tests/designer/run.mjs [--site reports/site] [--job J3] [--view 2d|3d] [--shots folder]
 * After every job: the exact result, what the agree-check still finds, undo back to the exact start, redo, save and
 * open again, and no page errors. The report is reports/designer/index.html.
 */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {openBrowser,openEditor,openProject,repo,serve} from '../site/harness.mjs';
import {parseProject} from '../../core/engineering/project-format.js';
import {partsAgree} from '../../core/engineering/parts-agree.js';
import {TODAY} from './today.mjs';
import {Person} from './person.mjs';
import {JOBS} from './jobs-change.mjs';
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i<0?d:process.argv[i+1];},only=arg('--job',null)?.split(','),views=arg('--view','2d,3d').split(','),shots=arg('--shots',null),out=path.join(repo,'reports/designer');mkdirSync(out,{recursive:true});if(shots)mkdirSync(shots,{recursive:true});
const site=await serve(path.resolve(arg('--site','reports/site'))),browser=await openBrowser({plain:true}),results=[];
const same=(a,b)=>isDeepStrictEqual({...a,routes:a.routes},{...b,routes:b.routes});

async function perform(job,view){
 const three=view==='3d',result={id:job.id,title:job.title,view:three?'3D Edit':'Smart 2D',limit:job.limit,ok:false};results.push(result);let page,me;
 try{
  const {file,routes}=await job.file(),opened=await openEditor(browser,site.url,{width:1440,height:900,deviceScaleFactor:shots?2:1});page=opened.page;page.setDefaultTimeout(8000);await page.evaluate(()=>{window.showSaveFilePicker=window.showOpenFilePicker=undefined;});await openProject(page,file,routes);me=new Person(page);
  if(three){await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit?.renderer?._camera);await page.waitForTimeout(500);await page.evaluate(()=>window.__threeEdit.renderer.setView('plan'));}else{await page.keyboard.press('Escape');await page.locator('#hifi-btn-fit-main').click();}
  await page.waitForTimeout(500);const start=await me.model(),began=Date.now(),at=p=>me.at(p,three);
  await job.run(me,at,{three,shot:async name=>{if(shots)await page.screenshot({path:path.join(shots,job.id+'-'+view+'-'+name+'.png')});}});
  Object.assign(result,{actions:me.actions,travel:Math.round(me.travel),waited:Math.round(me.waited),seconds:Math.round((Date.now()-began)/100)/10,log:me.log.slice()});
  const end=await me.model();if(shots)await page.screenshot({path:path.join(shots,job.id+'-'+view+'-end.png')});
  await job.screen?.(me);job.check(end,start);assert.ok(result.actions<=job.limit,result.actions+' actions, '+job.limit+' allowed: '+me.log.join(', '));
  const left=partsAgree(end).filter(f=>!job.open.includes(f.kind));assert.deepEqual(left.map(f=>f.text),job.finds||[],'what the agree-check finds');
  // Undo everything with quick presses, then do it again.
  for(let i=0;i<job.undo;i++){await me.key('Control+z');await page.waitForTimeout(30);}await me.until(()=>me.model(),m=>assert.ok(same(m,start)),'undo gives the exact start');
  for(let i=0;i<job.undo;i++){await me.key('Control+y');await page.waitForTimeout(30);}await me.until(()=>me.model(),m=>assert.ok(same(m,end)),'redo gives the exact end');
  // Save as the page does it, and read the file.
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.keyboard.press('Control+s')]),saved=parseProject(readFileSync(await d.path(),'utf8')).project.model;
  assert.ok(isDeepStrictEqual(saved.routes,end.routes),'the saved file has the same parts');assert.equal(saved.changeRecord?.length||0,job.record??1,'lines in the change record');
  assert.deepEqual(opened.errors,[],'page errors');result.ok=true;
 }catch(e){result.problem=e.message.split('\n').slice(0,12).join('\n');if(page)await page.screenshot({path:path.join(shots||out,'failed-'+job.id+'-'+view+'.png')}).catch(()=>{});if(me)result.log=me.log;}
 finally{await page?.context().close();}
 console.log((result.ok?'ok':'NOT OK')+' - '+job.id+' '+result.view+': '+(result.actions??'?')+' of '+job.limit+' actions, '+(result.travel??'?')+' px, waited '+(result.waited??'?')+' ms'+(result.ok?'':'\n   '+result.problem?.replaceAll('\n','\n   ')+'\n   '+(result.log||[]).join(', ')));
}
const queue=JOBS.filter(j=>!only||only.includes(j.id)).flatMap(j=>views.map(v=>()=>perform(j,v)));
await Promise.all(Array.from({length:3},async()=>{for(let next;(next=queue.shift());)await next();}));
await browser.close();site.close();results.sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true})||a.view.localeCompare(b.view));
const esc=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
writeFileSync(path.join(out,'index.html'),'<!doctype html><meta charset="utf-8"><title>Designer jobs</title><style>body{font:15px/1.5 system-ui;margin:32px;max-width:1100px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:8px;text-align:left;vertical-align:top}.no{color:#b91c1c}.yes{color:#047857}small{color:#555}</style><h1>Designer jobs</h1><p>Done with real mouse and keys in the packed site. One action is a click, a drag, a key, or a typed word or number with Enter. Compared with version '+TODAY.version+', where a whole line could not be changed in size at all.</p><table><tr><th>Job<th>View<th>Result<th>Actions<th>Mouse way<th>Waiting<th>What was done</tr>'+results.map(r=>'<tr><td>'+r.id+' '+esc(r.title)+'<td>'+r.view+'<td class="'+(r.ok?'yes">passed':'no">failed<br><small>'+esc(r.problem)+'</small>')+'<td>'+(r.actions??'')+' of '+r.limit+'<td>'+(r.travel??'')+' px<td>'+(r.waited??'')+' ms<td><small>'+esc((r.log||[]).join(', '))+'</small></tr>').join('')+'</table>');
writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,1));
if(results.some(r=>!r.ok))process.exitCode=1;
