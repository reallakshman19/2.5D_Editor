import {test,expect} from '@playwright/test';
import {throughMenus} from '../menu-clicks.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';
const root=process.env.DWG_CORPUS_ROOT,out=process.env.DWG_EVIDENCE||'reports/dwg-browser';
const manifest=JSON.parse(await fs.readFile(new URL('./corpus.json',import.meta.url),'utf8'));
test.beforeEach(({page})=>throughMenus(page));
test('50 distinct actual native LINE inspector contexts',async({page})=>{
 test.setTimeout(300000);test.skip(!root,'Set authenticated source corpus root');
 await fs.mkdir(out,{recursive:true});
 await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);
 const fixture=manifest.sources.find(x=>x.id==='D13');
 await page.locator('#hifi-input-pcf').setInputFiles(path.resolve(root,fixture.path));await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
 const candidates=await page.evaluate(()=>{
  const s=window.__cadCoordinator.session;
  return s.document.modelSpace.filter(e=>e.type==='LINE'&&s.dwgBinding.byEditorId.has(e.id)).slice(0,50).map(e=>({id:e.id,handle:e.handle,before:e.geometry.end}));
 });
 expect(candidates).toHaveLength(50);const observations=[];
 for(const row of candidates){
  try{
   await page.evaluate(async id=>{const c=window.__cadCoordinator,{applySelectionOp}=await import('/js/ui/cad/cad-selection-helpers.js');c._ctx?.showInspector?.();applySelectionOp(c,[c.session.getEntity(id)],'Selected native line');},row.id);
   const summary=page.locator('summary').filter({hasText:/^Native piping geometry$/});
   const detail=summary.locator('..');if(!await detail.evaluate(e=>e.open))await summary.click();await detail.getByLabel('Native centreline vertex').selectOption('1');
   const x=detail.getByRole('spinbutton',{name:/Native vertex X/}),beforeValue=Number(await x.inputValue()),target=beforeValue+1.25;
   const factor=await page.evaluate(async()=>{const {resolveEngineeringUnitPolicy}=await import('/formats/dxf/semantic/piping-semantic-projector.js');const u=resolveEngineeringUnitPolicy(window.__cadCoordinator.session.document);return u.isExplicit?u.mmPerSourceUnit:1;});
   await x.fill(String(target));await detail.getByRole('button',{name:'Apply source vertex'}).click();
   await page.waitForFunction(({id,x})=>Math.abs(window.__cadCoordinator.session.getEntity(id).geometry.end.x-x)>1e-9,{id:row.id,x:row.before.x},{timeout:15000});
   const after=await page.evaluate(id=>window.__cadCoordinator.session.getEntity(id).geometry.end,row.id);
   expect(after.x).toBeCloseTo(row.before.x+1.25/factor,8);expect(after.y).toBeCloseTo(row.before.y,8);expect(after.z).toBeCloseTo(row.before.z,8);
   observations.push({...row,after,beforeValue,target,status:'PASS'});
  }catch(e){observations.push({...row,status:'FAIL',reason:e.message});}
  await fs.writeFile(path.join(out,'50-inspector-edits.json'),JSON.stringify(observations,null,2));
 }
 expect(observations.filter(x=>x.status==='PASS')).toHaveLength(50);
 await page.screenshot({path:path.join(out,'50-inspector-edits.png')});
});
