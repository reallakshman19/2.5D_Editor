import {test,expect} from '@playwright/test';
import {throughMenus} from '../menu-clicks.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';
const source=process.env.DWG_LINE_SOURCE;
const out=process.env.DWG_EVIDENCE||'reports/dwg-browser';
test.beforeEach(({page})=>throughMenus(page));
test('DWG open shows missing reader details and keeps the previous drawing',async({page})=>{
  await page.route(/\/runtime\/dwg\/generated\/(?:codec|read-only)\.mjs$/,route=>route.fulfill({status:404,body:'Optional codec unavailable'}));
  await page.goto('http://127.0.0.1:3098/index.html');
  await page.waitForFunction(()=>window.__cadCoordinator);
  await page.click('#hifi-btn-new-dxf');
  await page.evaluate(()=>window.__cadCoordinator.commandBar.submit('LINE 0,0 1000,0'));
  const before=await page.evaluate(()=>window.__cadCoordinator.session.document.id);
  const buffer=Buffer.alloc(128);buffer.write('AC1024');
  await page.locator('#hifi-input-pcf').setInputFiles({name:'local-reader.dwg',mimeType:'application/octet-stream',buffer});
  const status=page.locator('#hifi-statusbar');
  await expect(status).toContainText('Load failed: local-reader.dwg');
  await expect(status).toContainText('DWG reader unavailable in this preview');
  expect(await page.evaluate(()=>({id:window.__cadCoordinator.session.document.id,entities:window.__cadCoordinator.session.document.entities.length}))).toEqual({id:before,entities:1});
});

test('Missing optional DWG codec keeps the editable drawing and DXF export available',async({page})=>{
  await page.route('**/runtime/dwg/generated/codec.mjs',route=>route.fulfill({status:404,body:'Optional codec unavailable'}));
  await page.goto('http://127.0.0.1:3098/index.html');
  await page.waitForFunction(()=>window.__cadCoordinator);
  await page.click('#hifi-btn-new-dxf');
  await page.evaluate(()=>window.__cadCoordinator.commandBar.submit('LINE 0,0 1000,0'));
  await page.click('#hifi-btn-save-dwg');
  const dialog=page.getByRole('dialog',{name:'Save DWG As'});
  await dialog.getByLabel('DWG target version').selectOption('AC1015');
  await dialog.getByRole('button',{name:'Encode DWG'}).click();
  await expect(dialog).toContainText('Binary writer not installed');
  await expect(dialog.getByRole('button',{name:'Download unverified DWG copy'})).toBeHidden();
  await dialog.getByRole('button',{name:'Cancel'}).click();
  expect(await page.evaluate(()=>window.__cadCoordinator.session.document.entities.length)).toBe(1);
  await expect(page.locator('#hifi-btn-export-dxf')).toBeEnabled();
});

test('D01 actual binary open, native endpoint edit, undo/redo and Save As',async({page})=>{
  test.skip(!source,'Set DWG_LINE_SOURCE to authentic AC1015 LINE drawing');
  await fs.mkdir(out,{recursive:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3098/index.html');
  await page.waitForFunction(()=>window.__cadCoordinator);
  await page.locator('#hifi-input-pcf').setInputFiles(source);
  await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
  const original=await page.evaluate(()=>{
    const s=window.__cadCoordinator.session,e=s.document.getEntity('1CA');
    return {id:e.id,handle:e.handle,geometry:e.geometry,source:s.dwgBinding.sourceSha256,version:s.dwgBinding.version,units:s.document.units};
  });
  expect(original.version).toBe('AC1015');
  await page.screenshot({path:path.join(out,'D01-open.png')});
  const expected={...original.geometry.end,x:original.geometry.end.x+12.5,y:original.geometry.end.y-7.25};
  await page.evaluate(async({id,expected})=>{
    const {EditGeometryCommand}=await import('/core/commands/cad/index.js');
    await window.__cadCoordinator.session.submitCommand(new EditGeometryCommand(id,{end:expected}));
  },{id:original.id,expected});
  const end=()=>page.evaluate(()=>window.__cadCoordinator.session.document.getEntity('1CA').geometry.end);
  expect(await end()).toEqual(expected);
  await page.evaluate(()=>window.__cadCoordinator.session.submitUndo());expect(await end()).toEqual(original.geometry.end);
  await page.evaluate(()=>window.__cadCoordinator.session.submitRedo());expect(await end()).toEqual(expected);
  const editor=await page.evaluate(()=>({dirty:window.__cadCoordinator.session.isDirty(),readerOnly:window.__cadCoordinator.session.dwgBinding.readerOnly}));
  expect(editor.dirty).toBe(true);
  await page.screenshot({path:path.join(out,'D01-edited.png')});
  // Export DXF must not mark the DWG clean.
  const dx=page.waitForEvent('download');await page.locator('#hifi-btn-export-dxf').evaluate(e=>e.click());const dxDownload=await dx;let dxfFailure=null;try{await dxDownload.saveAs(path.join(out,'D01-edited.dxf'));}catch(error){dxfFailure=error.message;}
  expect(await page.evaluate(()=>window.__cadCoordinator.session.isDirty())).toBe(true);
  await page.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());
  await page.getByRole('button',{name:'Encode DWG'}).click();
  await expect(page.getByRole('button',{name:'Encode DWG'})).toBeEnabled({timeout:60000});
  // Capture actual Blob bytes independently of headless-shell artifact transport.
  await page.evaluate(()=>{const real=URL.createObjectURL.bind(URL);window.__dwgTestBlobs=[];
    URL.createObjectURL=blob=>{window.__dwgTestBlobs.push(blob);return real(blob);};});
  const download=page.getByRole('button',{name:'Download unverified DWG copy'});
  let binary='FAIL',binaryFailure=null;
  if(await download.isVisible()){
    const d=page.waitForEvent('download');await download.click();try{await (await d).saveAs(path.join(out,'D01-edited.dwg'));binary='PARTIAL';}catch(error){binaryFailure=error.message;}
  }
  const captured=await page.evaluate(async()=>{const b=window.__dwgTestBlobs.at(-1);
    return b?Array.from(new Uint8Array(await b.arrayBuffer())):null;});
  if(captured){const bytes=Buffer.from(captured);expect(bytes.subarray(0,6).toString()).toBe('AC1015');
    await fs.writeFile(path.join(out,'D01-browser-blob.dwg'),bytes);if(binary==='FAIL')binary='BLOB_CAPTURED_DOWNLOAD_FAILED';}
  const dialog=await page.locator('dialog[open]').innerText();
  await fs.writeFile(path.join(out,'D01-browser.json'),JSON.stringify({original,expected,editor,binary,dxfFailure,binaryFailure,dialog,errors},null,2));
  if(!editor.readerOnly)expect(['PARTIAL','BLOB_CAPTURED_DOWNLOAD_FAILED']).toContain(binary);
  else expect(dialog).toContain('writer not installed');
});

test('C1/G1 corrupted replacement, durable source recovery and supersession',async({page})=>{
  test.skip(!source,'Set DWG_LINE_SOURCE to authentic AC1015 LINE drawing');
  await fs.mkdir(out,{recursive:true});await page.goto('http://127.0.0.1:3098/index.html');
  await page.waitForFunction(()=>window.__cadCoordinator);
  const input=page.locator('#hifi-input-pcf');
  await input.setInputFiles(source);await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
  const binding=()=>page.evaluate(()=>{const s=window.__cadCoordinator.session;return {sha:s.dwgBinding?.sourceSha256,name:s.sourceName,dirty:s.isDirty(),id:s.document?.id};});
  const original=await binding();
  await page.evaluate(async()=>{
    const s=window.__cadCoordinator.session;const e=s.document.getEntity('1CA');
    const {EditGeometryCommand}=await import('/core/commands/cad/index.js');
    await s.submitCommand(new EditGeometryCommand(e.id,{end:{...e.geometry.end,x:e.geometry.end.x+12.5}}));
    await s.recoveryJournal.whenIdle();
  });
  const key=await page.evaluate(()=>window.__cadCoordinator.session.recoveryRecordKey);expect(key).toBeTruthy();
  const snapshot=await page.evaluate(async key=>{
    const m=await import('/runtime/cad/native-recovery-journal.js'),db=await m.openNativeRecoveryDb();
    try{const row=await m.readRecoveryRecord(db,key);return {sha:row.dwgSource.sourceSha256,size:row.dwgSource.file.size,dirty:row.dirty};}finally{db.close();}
  },key);expect(snapshot.sha).toBe(original.sha);expect(snapshot.dirty).toBe(true);
  const bytes=await fs.readFile(source);
  await input.setInputFiles({name:'truncated.dwg',mimeType:'application/octet-stream',buffer:bytes.subarray(0,100)});
  await page.waitForTimeout(1500);expect(await binding()).toEqual({...original,dirty:true});
  await page.reload();await page.waitForFunction(()=>window.__cadCoordinator);
  const recovered=await page.evaluate(async key=>{
    const m=await import('/runtime/cad/native-recovery-journal.js'),db=await m.openNativeRecoveryDb();
    const row=await m.readRecoveryRecord(db,key);db.close();const s=window.__cadCoordinator.session;
    await s.restoreRecovery(row);return {sha:s.dwgBinding?.sourceSha256,dirty:s.isDirty(),end:s.document.getEntity('1CA').geometry.end};
  },key);
  expect(recovered.sha).toBe(original.sha);expect(recovered.dirty).toBe(true);
  const run=await page.evaluate(async()=>{
    const m=await import('/runtime/dwg/client.js');const client=m.createDwgClient(),s=window.__cadCoordinator.session;
    const bytes=await s.dwgBinding.file.arrayBuffer();const first=client.run('open',{bytes},{generation:1}).catch(e=>e.code);
    const second=client.run('open',{bytes},{generation:2});return {first:await first,sha:(await second).sourceSha256};
  });expect(run.first).toBe('CAD_LOAD_SUPERSEDED');expect(run.sha).toBe(original.sha);
  await fs.writeFile(path.join(out,'C1-G1-recovery.json'),JSON.stringify({original,snapshot,recovered,run},null,2));
});

const corpusRoot=process.env.DWG_CORPUS_ROOT;
const manifest=JSON.parse(await fs.readFile(new URL('./corpus.json',import.meta.url),'utf8'));
for(const fixture of manifest.sources.filter(f=>/^D(0[1-9]|1[0-2])$/.test(f.id)||['D13','D14','D17','D18','D21','D23'].includes(f.id))){
  test('Pilot '+fixture.id+' native production open',async({page})=>{
    test.skip(!corpusRoot,'Set DWG_CORPUS_ROOT to the checked source corpus');
    await fs.mkdir(out,{recursive:true});await page.goto('http://127.0.0.1:3098/index.html');
    await page.waitForFunction(()=>window.__cadCoordinator);
    await page.locator('#hifi-input-pcf').setInputFiles(path.resolve(corpusRoot,fixture.path));
    await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
    const detail=await page.evaluate(()=>{const s=window.__cadCoordinator.session,d=s.document,b=s.dwgBinding;
      return {version:b.version,sha:b.sourceSha256,rootEntities:d.entities.length,indexedEntities:d.entityIndex.size,
        mapped:b.byEditorId.size,readOnly:d.readOnly,primitives:s.renderModel.primitives.length,issues:b.issues};});
    await fs.writeFile(path.join(out,fixture.id+'-pilot.json'),JSON.stringify(detail,null,2));
    await page.screenshot({path:path.join(out,fixture.id+'-pilot.png')});
    expect(detail.version).toBe(fixture.version);expect(detail.readOnly).toBe(false);expect(detail.indexedEntities).toBeGreaterThan(0);
  });
}

test('New 2D native geometry-only binary Save As',async({page})=>{
  await fs.mkdir(out,{recursive:true});await page.goto('http://127.0.0.1:3098/index.html');
  await page.waitForFunction(()=>window.__cadCoordinator);
  await page.locator('#hifi-btn-new-dxf').evaluate(e=>e.click());
  await page.waitForFunction(()=>window.__cadCoordinator.session.document);
  await page.evaluate(async()=>{
    const s=window.__cadCoordinator.session;
    const {AddEntityCommand}=await import('/core/commands/cad/index.js');
    const {DxfEntity}=await import('/formats/dxf/model/dxf-entity.js');
    await s.submitCommand(new AddEntityCommand(new DxfEntity({type:'LINE',layerId:'0',geometry:{start:{x:0,y:0,z:0},end:{x:100,y:25,z:10}}})));
  });
  await page.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());
  await page.getByLabel('DWG target version').selectOption('AC1015');
  await page.getByLabel('DWG save method').selectOption('simple');
  await page.getByRole('button',{name:'Encode DWG'}).click();
  const download=page.getByRole('button',{name:'Download unverified DWG copy'});
  await expect(download).toBeVisible({timeout:60000});
  await page.evaluate(()=>{const real=URL.createObjectURL.bind(URL);window.__dwgTestBlobs=[];URL.createObjectURL=b=>{window.__dwgTestBlobs.push(b);return real(b);};});
  await download.click();
  const bytes=Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await window.__dwgTestBlobs.at(-1).arrayBuffer()))));
  expect(bytes.subarray(0,6).toString()).toBe('AC1015');
  await fs.writeFile(path.join(out,'new-2d-browser.dwg'),bytes);
  await page.screenshot({path:path.join(out,'new-2d-browser.png')});
});
for(const fixture of manifest.sources.filter(f=>f.holdout||['D20','D22'].includes(f.id))){
  test('Final replay '+fixture.id+' actual browser open',async({page})=>{
    test.skip(!corpusRoot,'Set DWG_CORPUS_ROOT to the checked source corpus');
    await fs.mkdir(out,{recursive:true});await page.goto('http://127.0.0.1:3098/index.html');
    await page.waitForFunction(()=>window.__cadCoordinator);
    await page.locator('#hifi-input-pcf').setInputFiles(path.resolve(corpusRoot,fixture.path));
    await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding,undefined,{timeout:60000});
    const detail=await page.evaluate(()=>{const s=window.__cadCoordinator.session,d=s.document,b=s.dwgBinding;
      return {version:b.version,sha:b.sourceSha256,rootEntities:d.entities.length,indexedEntities:d.entityIndex.size,readOnly:d.readOnly,primitives:s.renderModel.primitives.length,issues:b.issues.length};});
    await fs.writeFile(path.join(out,fixture.id+'-final.json'),JSON.stringify(detail,null,2));
    await page.screenshot({path:path.join(out,fixture.id+'-final.png')});
    expect(detail.version).toBe(fixture.version);expect(detail.readOnly).toBe(false);expect(detail.indexedEntities).toBeGreaterThan(0);
  });
}
test('DWG worker opens actual source without external network after application boot',async({page})=>{
  test.skip(!source,'Set DWG_LINE_SOURCE');
  await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);
  const external=[];await page.route('**/*',r=>{const url=r.request().url();if(url.startsWith('http://127.0.0.1:3098/')||url.startsWith('blob:'))return r.continue();external.push(url);return r.abort();});
  await page.locator('#hifi-input-pcf').setInputFiles(source);await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
  const result=await page.evaluate(()=>({version:window.__cadCoordinator.session.dwgBinding.version,entities:window.__cadCoordinator.session.document.entityIndex.size}));
  expect(result.version).toBe('AC1015');await fs.writeFile(path.join(out,'offline-worker.json'),JSON.stringify({result,external},null,2));
});
test('C1 genuine DWG mislabeled DXF is recognized by binary signature',async({page})=>{
  test.skip(!source,'Set DWG_LINE_SOURCE');
  await page.goto('http://127.0.0.1:3098/index.html');await page.waitForFunction(()=>window.__cadCoordinator);
  await page.locator('#hifi-input-pcf').setInputFiles({name:'actual-binary.dxf',mimeType:'application/octet-stream',buffer:await fs.readFile(source)});
  await page.waitForFunction(()=>window.__cadCoordinator.session.dwgBinding);
  const result=await page.evaluate(()=>{const s=window.__cadCoordinator.session;return {name:s.sourceName,version:s.dwgBinding.version,issue:s.dwgBinding.issues.find(x=>x.code==='EXTENSION_MISMATCH')};});
  expect(result.name).toBe('actual-binary.dwg');expect(result.version).toBe('AC1015');expect(result.issue).toBeTruthy();
  await fs.writeFile(path.join(out,'mislabeled-binary.json'),JSON.stringify(result,null,2));
});
