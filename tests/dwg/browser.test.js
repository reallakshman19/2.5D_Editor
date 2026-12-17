import {test,expect} from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';
const source=process.env.DWG_LINE_SOURCE;
const out=process.env.DWG_EVIDENCE||'reports/dwg-browser';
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
  const download=page.getByRole('button',{name:'Download unverified DWG copy'});
  let binary='FAIL',binaryFailure=null;
  if(await download.isVisible()){
    const d=page.waitForEvent('download');await download.click();try{await (await d).saveAs(path.join(out,'D01-edited.dwg'));binary='PARTIAL';}catch(error){binaryFailure=error.message;}
  }
  const dialog=await page.locator('dialog').innerText();
  await fs.writeFile(path.join(out,'D01-browser.json'),JSON.stringify({original,expected,editor,binary,dxfFailure,binaryFailure,dialog,errors},null,2));
  if(!editor.readerOnly)expect(binary).toBe('PARTIAL');
  else expect(dialog).toContain('writer not installed');
});
