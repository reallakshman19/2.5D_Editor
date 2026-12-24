import {test,expect} from '@playwright/test';
import {throughMenus} from '../menu-clicks.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

let server,origin;
test.beforeEach(({page})=>throughMenus(page));
test.beforeAll(async()=>{
  server=createServer(async(req,res)=>{
    if(req.url==='/'){
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><body></body>');
      return;
    }
    if(req.url==='/runtime/dwg/generated/codec.mjs'){
      res.setHeader('Content-Type','application/javascript');
      res.end('export default '+testPatchCodec.toString());
      return;
    }
    if(!/^\/(js|runtime|formats|core)\/(?:[\w-]+\/)*[\w.-]+\.js$/.test(req.url)){
      res.writeHead(404).end();
      return;
    }
    try{
      const source=await readFile(new URL('../..'+req.url,import.meta.url));
      res.setHeader('Content-Type','application/javascript');
      res.end(source);
    }catch{res.writeHead(404).end();}
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  origin='http://127.0.0.1:'+server.address().port;
});
test.afterAll(async()=>{await new Promise(resolve=>server.close(resolve));});

// Substitute the codec at its module boundary. The dialog, worker, native
// patch verification and download path all run unchanged for these controls.
function testPatchCodec(){
  const text=new TextEncoder(),files=new Map();
  const projection=x=>text.encode([
    0,'SECTION',2,'ENTITIES',0,'LINE',5,'40',330,'1F',8,'0',
    10,0,20,0,30,0,11,x,21,0,31,0,0,'ENDSEC',0,'EOF','',
  ].join('\n'));
  let mode=0,receiving=false;
  return {
    FS:{writeFile:(path,bytes)=>files.set(path,bytes),readFile:path=>files.get(path),unlink:path=>files.delete(path)},
    HEAPF64:new Float64Array(16),
    _malloc:()=>8,_free(){},_bridge_close(){},
    ccall(name){
      if(name==='bridge_open'){
        mode=files.get('/input')[6];receiving=files.get('/input')[7]===1;
      }else if(name==='bridge_inventory_graph'){
        const ownerHex=receiving&&mode===2?'20':'1F',end=receiving&&mode!==1?10:5;
        const graph={schema:1};
        const objects=[
          {handleHex:'1F',type:'BLOCK_HEADER',graph},
          {handleHex:'20',type:'BLOCK_HEADER',graph},
          {handleHex:'10',type:'LAYER',graph},
          {handleHex:'40',type:'LINE',entity:true,ownerHex,layerHex:'10',space:'model',start:[0,0,0],end:[end,0,0],graph},
        ];
        files.set('/inventory',text.encode(JSON.stringify({objects})));
      }else if(name==='bridge_project')files.set('/projection.dxf',projection(receiving&&mode!==1?10:5));
      else if(name==='bridge_write'){
        const bytes=files.get('/input').slice();bytes[7]=1;files.set('/output.dwg',bytes);
      }else if(name!=='bridge_patch')throw Error('Unexpected codec call '+name);
      return 0;
    },
  };
}

for(const [mode,description] of [[0,'retained field'],[1,'wrong value'],[2,'wrong owner']]){
  test('Default patch Save DWG As checks '+description,async({page})=>{
    await page.goto(origin);
    await page.evaluate(async mode=>{
      const {chooseDwgSave}=await import('/js/ui/cad/dwg-save.js');
      const text=new TextEncoder(),bytes=new Uint8Array(128);bytes.set(text.encode('AC1015'));bytes[6]=mode;
      const projection=x=>text.encode([
        0,'SECTION',2,'ENTITIES',0,'LINE',5,'40',330,'1F',8,'0',
        10,0,20,0,30,0,11,x,21,0,31,0,0,'ENDSEC',0,'EOF','',
      ].join('\n'));
      chooseDwgSave({
        document:{id:'control',contentStateId:1},
        sourceName:'control.dwg',
        dwgBinding:{version:'AC1015',file:new Blob([bytes]),projection:projection(5)},
        authority:{save:()=>({revision:1,contentStateId:1,bytes:projection(10)})},
      },()=>{});
    },mode);
    await expect(page.getByLabel('DWG save method')).toHaveValue('patch');
    await page.getByRole('button',{name:'Encode DWG'}).click();
    const report=page.getByRole('button',{name:'Download compatibility report'});
    await expect(report).toBeVisible();
    await expect(page.getByRole('button',{name:'Download Original (unchanged)'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Download unverified DWG copy'})).toBeVisible({visible:mode===0});
    const status=mode===0?'1 requested field edits verified':'LINE 40 (end)';
    await expect(page.locator('dialog p')).toContainText(status);
    await page.evaluate(()=>{
      URL.createObjectURL=blob=>{window.patchTestReceipt=blob.text();return 'blob:patch-test';};
      HTMLAnchorElement.prototype.click=()=>{};
    });
    await report.click();
    const receipt=await page.evaluate(async()=>JSON.parse(await window.patchTestReceipt));
    expect(receipt.editVerification).toMatchObject({
      reader:'codec-self-read-only',status:mode===0?'verified':'failed',expected:1,verified:mode===0?1:0,
    });
    if(mode!==0)expect(receipt.editVerification.firstFailure).toMatchObject({handleHex:'40',field:'end'});
  });
}
