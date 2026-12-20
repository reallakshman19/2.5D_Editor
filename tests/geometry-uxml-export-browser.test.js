import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {toCeg} from '../vendor/pipe-component-data/src/index.js';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-bridge.js';
import {readNativeXmlText} from '../formats/uxml/native-xml-stream.js';
import {collectGeometry} from '../vendor/geometry-contract/geometry-contract.mjs';
async function load(){for(const spec of ['@playwright/test','playwright/test'])try{return await import(spec)}catch{}return import(pathToFileURL(path.join(process.env.ENGINEERING_TEST_DEPS||path.dirname(process.execPath),'node_modules','playwright','test.mjs')).href);}
const {test}=await load();
test('geometry-first actual WT01 pipe settings and native exchange',async({page},testInfo)=>{
 const input=JSON.parse(await fs.readFile(new URL('./fixtures/geometry-wt01-real-pipe.json',import.meta.url),'utf8'));
 const graph=toCeg(input);for(const c of Object.values(graph.components)){c.attributes={...c.attributes,...c.derived?.engineeringAttributes};c.derived={...c.derived,sourceAnchorRolesExplicit:true};}
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:3098/index.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});
 await page.locator('#hifi-btn-piping').click();
 await page.locator('#hifi-input-pcf').setInputFiles({name:'actual-WT01-pipe.uxml',mimeType:'application/xml',buffer:Buffer.from(cegToUxmlXml(graph))});
 await page.waitForFunction(()=>!!window.__viewerShell.getRouteEngine().getState().model.uxmlSource);
 const settings=async(enabled)=>{
  await page.getByRole('button',{name:'Runtime settings',exact:true}).click();
  const d=page.locator('dialog[open]').last();
  await d.getByLabel(/UXML publish resolved physical geometry for RVM/).fill(enabled?'1':'0');
  await d.getByLabel(/UXML recover explicit route tangents/).fill(enabled?'1':'0');
  await d.getByLabel(/UXML route datum matching tolerance/).fill('1');
  await d.getByRole('button',{name:'Apply',exact:true}).click();
  await d.getByRole('button',{name:'Close',exact:true}).click();
 };
 const download=async()=>{const ev=page.waitForEvent('download',{timeout:30000});await page.locator('#hifi-btn-export-uxml').click();return fs.readFile(await (await ev).path(),'utf8');};
 await settings(true);const full=await download(),doc=readNativeXmlText(full),geometry=collectGeometry(doc);assert.ok(geometry.bodies.length>=1,'Physical geometry in actual browser UXML export');
 assert.ok(geometry.bodies.every(x=>x.body.asset.kind==='mesh'));
 await fs.writeFile(testInfo.outputPath('geometry-first-WT01-pipe.uxml'),full);
 await page.screenshot({path:testInfo.outputPath('geometry-first-WT01-pipe.png'),fullPage:true});
 await settings(false);const old=readNativeXmlText(await download());assert.equal(collectGeometry(old).bodies.length,0);
 assert.deepEqual(doc.anchors,old.anchors);assert.deepEqual(errors,[]);
 console.log('GEO_BROWSER_ACTUAL',JSON.stringify({source:'WT01 actual source pipe extract',bodies:geometry.bodies.length,anchors:doc.anchors.length,optIn:true,legacyParity:true,errors}));
});
