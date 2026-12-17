import {test,expect} from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';
const out=process.env.DWG_EVIDENCE||'reports/dwg-browser';
const scenarios=[
 ['LINE','AC1015',{start:{x:0,y:0,z:0},end:{x:100,y:25,z:10}}],
 ['CIRCLE','AC1018',{center:{x:10,y:15,z:20},radius:5}],
 ['ARC','AC1021',{center:{x:-10,y:15,z:20},radius:7,startAngle:330,endAngle:20}],
 ['POINT','AC1024',{point:{x:1,y:2,z:3}}],
 ['LWPOLYLINE','AC1027',{vertices:[{x:0,y:0,bulge:0.25,startWidth:1,endWidth:2},{x:25,y:8,bulge:-0.1,startWidth:2,endWidth:3},{x:40,y:0,bulge:0,startWidth:0,endWidth:0}],closed:true,elevation:2,constantWidth:0},{flags:1}],
 ['ELLIPSE','AC1032',{center:{x:12,y:-6,z:0},majorAxis:{x:10,y:3,z:0},ratio:0.5,startParam:0,endParam:Math.PI*2}],
];
for(const [type,version,geometry,attributes] of scenarios)test('New authoring '+type+' '+version+' local binary journey',async({page})=>{
 await fs.mkdir(out,{recursive:true});await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);
 await page.locator('#hifi-btn-new-dxf').evaluate(e=>e.click());await page.waitForFunction(()=>window.__cadCoordinator.session.document);
 await page.evaluate(async({type,geometry,attributes})=>{
  const s=window.__cadCoordinator.session,{AddEntityCommand}=await import('/core/commands/cad/index.js'),{DxfEntity}=await import('/formats/dxf/model/dxf-entity.js');
  await s.submitCommand(new AddEntityCommand(new DxfEntity({type,geometry,attributes,layerId:'0'})));
 },{type,geometry,attributes});
 await page.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());await page.getByLabel('DWG target version').selectOption(version);await page.getByLabel('DWG save method').selectOption('simple');
 const started=Date.now();await page.getByRole('button',{name:'Encode DWG'}).click();
 await expect(page.getByRole('button',{name:'Encode DWG'})).toBeEnabled({timeout:60000});
 const elapsedMs=Date.now()-started,dialog=await page.locator('dialog[open]').innerText();
 await fs.writeFile(path.join(out,'author-'+type+'.json'),JSON.stringify({type,version,geometry,attributes,elapsedMs,dialog},null,2));
 expect(dialog).toContain('Geometry copy reopened with a separate codec');
 await page.evaluate(()=>{const real=URL.createObjectURL.bind(URL);window.__dwgTestBlobs=[];URL.createObjectURL=b=>{window.__dwgTestBlobs.push(b);return real(b);};});
 await page.getByRole('button',{name:'Download unverified DWG copy'}).click();
 const bytes=Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await window.__dwgTestBlobs.at(-1).arrayBuffer()))));
 expect(bytes.subarray(0,6).toString()).toBe(version);
 const file=path.join(out,'author-'+type+'.dwg');await fs.writeFile(file,bytes);
 await page.screenshot({path:path.join(out,'author-'+type+'.png')});await page.getByRole('button',{name:'Cancel'}).click();
 await page.locator('#hifi-input-pcf').setInputFiles(file);await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
 expect(await page.evaluate(()=>window.__cadCoordinator.session.dwgBinding.version)).toBe(version);
 expect(await page.evaluate(type=>window.__cadCoordinator.session.document.modelSpace.some(e=>e.type===type),type)).toBe(true);
});
test('Actual D09 geometry-copy report binds original DWG and captured DXF hashes separately',async({page})=>{
 const root=process.env.DWG_CORPUS_ROOT;test.skip(!root,'Set actual source corpus');
 await fs.mkdir(out,{recursive:true});const manifest=JSON.parse(await fs.readFile(new URL('./corpus.json',import.meta.url),'utf8'));
 const fixture=manifest.sources.find(x=>x.id==='D09'),file=path.resolve(root,fixture.path);
 const {createHash}=await import('node:crypto'),originalHash=createHash('sha256').update(await fs.readFile(file)).digest('hex');
 await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);
 await page.locator('#hifi-input-pcf').setInputFiles(file);await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
 const snapshot=await page.evaluate(async()=>{const s=window.__cadCoordinator.session,{sha256}=await import('/formats/dwg/probe.js');const b=s.authority.save();return {sha:await sha256(b.bytes),revision:b.revision};});
 await page.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());await page.getByLabel('DWG target version').selectOption('AC1027');await page.getByLabel('DWG save method').selectOption('simple');
 await page.getByRole('button',{name:'Encode DWG'}).click();await expect(page.getByRole('button',{name:'Download compatibility report'})).toBeVisible({timeout:60000});
 await page.evaluate(()=>{const real=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{window.__dwgReport=b;return real(b);};});
 await page.getByRole('button',{name:'Download compatibility report'}).click();
 const report=await page.evaluate(async()=>JSON.parse(await window.__dwgReport.text()));
 expect(report.lineage).toEqual({inputKind:'DXF_PROJECTION',inputSha256:snapshot.sha,originalDwgSha256:originalHash,capturedProjectionSha256:snapshot.sha,capturedRevision:snapshot.revision});
 expect(report.verification).toBe('separate-codec-geometry-readback');expect(snapshot.sha).not.toBe(originalHash);
 await fs.writeFile(path.join(out,'D09-lineage-report.json'),JSON.stringify(report,null,2));
});
