/**
 * The selection bar: a line, a pipe, a beam and a guide moved by dragging, by an arrow and by a
 * typed value, in 2D Draw, Smart 2D Model and 3D Edit; drawn lines turned into pipe and steel.
 *   node tests/site/selection-bar-browser.mjs --site _site [--width 1100]
 */
import assert from 'node:assert/strict';
import {drawLine,openBrowser,openEditor,openProject,option,serve} from './harness.mjs';

const site=await serve(option('--site','_site')),browser=await openBrowser(),done=text=>console.log('ok - '+text);
const at=(page,p,three=false)=>page.evaluate(([p,three])=>{
 const r=three?window.__threeEdit.renderer:window.__viewerShell.renderer,c=r._renderer.domElement.getBoundingClientRect(),q=window.__cadCoordinator.hasDocument()?p:[p[0]/1000,p[2]/1000,-p[1]/1000],n=r.projectWorldToNdc(...q);
 return {x:c.left+(n.x+1)*c.width/2,y:c.top+(1-n.y)*c.height/2};
},[p,three]);
/** Where the tip of an arrow is on the screen. */
const tip=async(page,axis,three=false)=>(await page.waitForFunction(([axis,three])=>{
 const r=three?window.__threeEdit.renderer:window.__viewerShell.renderer,c=r._renderer.domElement.getBoundingClientRect();let g=null;r._scene.traverse(o=>{if(!g&&o.visible&&/translation gizmo/.test(o.name))g=o;});
 const h=g?.children.find(h=>h.userData.threeEditHandle===axis);if(!h||!document.querySelector('.edit-bar:not([hidden])'))return null;const p=h.cone.getWorldPosition(g.position.clone()),n=r.projectWorldToNdc(p.x,p.y,p.z);return {x:c.left+(n.x+1)*c.width/2,y:c.top+(1-n.y)*c.height/2};
},[axis,three])).jsonValue();
async function drag(page,a,b,end='up'){
 await page.mouse.move(a.x,a.y);await page.mouse.down();for(let i=1;i<=6;i++)await page.mouse.move(a.x+(b.x-a.x)*i/6,a.y+(b.y-a.y)*i/6);
 if(end!=='up')for(const k of end)await page.keyboard.press(k);await page.mouse.up();
}
/** Esc lets go of the previous part first, so that its bar can't be in the way of the click. */
const bar=page=>page.locator('.edit-bar:visible'),pick=async(page,p)=>{await page.keyboard.press('Escape');await until(()=>page.evaluate(()=>window.__viewerShell.getSharedSelection().length),n=>assert.equal(n,0),'Esc lets go');await bar(page).waitFor({state:'hidden'});await page.mouse.click(p.x,p.y);await bar(page).waitFor();};
const lines=page=>page.evaluate(()=>window.__cadCoordinator.session.document.entities.map(e=>[e.geometry.start.x,e.geometry.start.y,e.geometry.end.x,e.geometry.end.y].map(v=>Math.round(v*1e6)/1e6)));
const model=page=>page.evaluate(()=>{const m=window.__viewerShell.getRouteEngine().getState().model,r=v=>Math.round(v*1e6)/1e6;return Object.fromEntries([...m.routes.map(x=>[x.id,x.nodes.map(n=>[n.x,n.y,n.z].map(r))]),...m.guides.map(g=>[g.id,g.points.map(p=>[p.x,p.y,p.z].map(r))])]);});
const until=(read,want,what)=>async function(){for(let i=0;i<60;i++){try{want(await read());return;}catch(e){if(i===59)throw Error(what+': '+e.message);await new Promise(f=>setTimeout(f,100));}}}();
const apply=async(page,button,values)=>{await bar(page).getByRole('button',{name:button+' selection',exact:true}).click();for(const v of values){await page.keyboard.type(v);await page.keyboard.press('Tab');}await page.keyboard.press('Enter');};
/** What changed between two readings, as the shift of every point of every changed object. */
const shifts=(before,after)=>Object.fromEntries(Object.entries(after).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(before[k])).map(([k,v])=>[k,before[k]?v.map((p,i)=>p.map((c,j)=>Math.round((c-before[k][i][j])*1e6)/1e6)):'new']));

async function drawing(width){
 const {page,context,errors,dialogs}=await openEditor(browser,site.url,{width,height:900});page.setDefaultTimeout(8000);
 await page.click('#hifi-mode-draw');for(const l of ['LINE 0,0 6000,0','LINE 0,4000 6000,4000','LINE 6000,0 6000,4000'])await drawLine(page,l);await page.click('#hifi-btn-fit-main');await page.waitForTimeout(300);
 assert.equal(await page.locator('.hud-overlay').isVisible(),false);const start=await lines(page),first=want=>until(()=>lines(page),v=>assert.deepEqual(v,[want,...start.slice(1)]),'line');
 let a=await at(page,[1500,0,0]);await pick(page,a);await drag(page,a,await at(page,[1500,900,0]));await first([0,900,6000,900]);
 a=await at(page,[1500,900,0]);await drag(page,a,{x:a.x+2,y:a.y-40},['4','0','0','Enter']);await first([0,1300,6000,1300]);
 let t=await tip(page,'X');await drag(page,t,{x:t.x+(await at(page,[600,0,0])).x-(await at(page,[0,0,0])).x,y:t.y});await first([600,1300,6600,1300]);
 await apply(page,'Move',['-600','-1300']);await first([0,0,6000,0]);
 a=await at(page,[1500,0,0]);await drag(page,a,{x:a.x+50,y:a.y-50},['Escape']);await page.waitForTimeout(200);await first([0,0,6000,0]);
 await apply(page,'Rotate',['90']);await until(()=>lines(page),v=>assert.deepEqual(v[0],[3000,-3000,3000,3000]),'rotate');
 for(let i=0;i<5;i++){await page.keyboard.press('Control+z');await page.waitForTimeout(150);}await until(()=>lines(page),v=>assert.deepEqual(v,start),'undo');
 // A drag that starts on empty canvas still draws the selection rectangle.
 await drag(page,await at(page,[6300,3500,0]),await at(page,[5500,500,0]));await until(()=>page.evaluate(()=>window.__viewerShell.getSharedSelection().length),n=>assert.equal(n,1),'rectangle');assert.deepEqual(await lines(page),start);
 done(width+' px: a drawn line moves by drag, arrow and typed value; Esc and undo bring it back');
 await page.keyboard.press('Control+a');await bar(page).getByRole('button',{name:'To model',exact:true}).click();const form=page.getByRole('region',{name:'To model'});
 await form.getByLabel('Level of the drawing plane (mm)').fill('3500');await form.getByRole('button',{name:'Create pipes'}).click();await form.getByText('3 pipes created').waitFor();
 assert.deepEqual(Object.values(await model(page)),start.map(l=>[[l[0],l[1],3500],[l[2],l[3],3500]]));
 await form.getByRole('button',{name:'Steel',exact:true}).click();await form.getByLabel('Level of the lines (mm)').fill('3000');await form.getByLabel('Member section family').selectOption('UB');await form.getByLabel('Member section',{exact:true}).selectOption({index:5});await form.getByLabel('Steel grade').fill('S355');
 await form.getByRole('button',{name:'Create members'}).click();await form.getByText('3 steel members created').waitFor();assert.deepEqual(await lines(page),start);
 await form.getByRole('button',{name:'Show in Smart 2D Model'}).click();await page.waitForFunction(()=>!window.__cadCoordinator.hasDocument());assert.equal(Object.keys(await model(page)).length,6);
 await page.keyboard.press('Control+z');await until(()=>model(page),m=>assert.equal(Object.keys(m).length,3),'one step back');await page.keyboard.press('Control+z');await until(()=>model(page),m=>assert.equal(Object.keys(m).length,0),'two steps back');
 done(width+' px: drawn lines become pipes and steel, one undo step each');assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);await context.close();
}
async function modelling(width,three){
 const {page,context,errors,dialogs}=await openEditor(browser,site.url,{width,height:900});page.setDefaultTimeout(8000);await openProject(page);
 await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine(),run=(type,payload)=>e.executeAsync({type,payload,meta:{source:'test'}});
  await run('ROUTE_POLYLINE_CREATE',{routeId:'pipe',points:[{x:-3000,y:-2500,z:4000},{x:9000,y:-2500,z:4000}],spec:{size:'150',odMm:168.3,wallThicknessMm:7.11}});await run('GUIDE_CREATE',{id:'guide',type:'LINE',points:[{x:-3000,y:-3500,z:0},{x:9000,y:-3500,z:0}]});});
 await page.click('#hifi-btn-fit-main');await page.waitForTimeout(400);
 if(three){await page.click('#hifi-tab-three-edit');await page.waitForTimeout(800);}await page.waitForTimeout(400);
 const steel=await page.evaluate(()=>Object.fromEntries(window.__viewerShell.getRouteEngine().getState().model.routes.filter(r=>r.spec.custom?.['STEEL-MARK']).map(r=>[r.spec.custom['STEEL-MARK'],r.id]))),where=p=>at(page,p,three);
 const step=async(act,want,what)=>{const before=await model(page);await act();await until(()=>model(page),m=>assert.deepEqual(shifts(before,m),want),width+(three?' 3D ':' Smart 2D ')+what);};
 const both=d=>[d,d];
 // In 3D the guide is pulled away from the frame, where nothing is near enough to snap to.
 for(const [id,p,d] of [['pipe',[1000,-2500,4000],600],['guide',[1000,-3500,0],three?-600:600],[steel.S1,[1500,2000,4500],600]]){
  await pick(page,await where(p));
  await step(async()=>drag(page,await where(p),await where([p[0],p[1]+d,p[2]])),{[id]:both([0,d,0])},id+' drag');
  await step(()=>apply(page,'Move',['0',String(-d)]),{[id]:both([0,-d,0])},id+' typed');
  if(id===steel.S1)continue;
  const before=await model(page),t=await tip(page,'X',three),o=await where([0,0,0]),x=await where([900,0,0]);await drag(page,t,{x:t.x+x.x-o.x,y:t.y+x.y-o.y});
  await until(()=>model(page),m=>{const s=shifts(before,m)[id];assert.ok(s,'moved');assert.deepEqual(s[0],s[1]);assert.ok(s[0][0]>200&&!s[0][1]&&!s[0][2],JSON.stringify(s));},id+' arrow');
  await page.keyboard.press('Control+z');await until(()=>model(page),m=>assert.deepEqual(m,before),id+' undo');
 }
 // With something selected the Smart 2D canvas still thins its labels and rests; the arrows ask for their own redraws.
 if(!three){const r=await page.evaluate(async()=>{const r=window.__viewerShell.renderer,wait=ms=>new Promise(f=>setTimeout(f,ms));await wait(300);const n=r._engineeringFrames;await wait(500);return {arrows:r._externalOverlays.size,busy:r.hasPipingOverlays(),thinned:r._labelPublication.policy.dedicated,drawn:r._engineeringFrames-n};});assert.ok(r.arrows>0,'arrows shown');assert.deepEqual({busy:r.busy,thinned:r.thinned,drawn:r.drawn},{busy:false,thinned:true,drawn:0});}
 // An arrow that is pressed but not pulled is a plain click on the part behind it.
 {const mid=[1500,2000,4500];await pick(page,await where(mid));await tip(page,'X',three);const before=await model(page),seen=()=>page.evaluate(()=>[window.__threeEdit.getLastPick()?.sequence||0,window.__viewerShell.getSharedSelection().length]),[picks]=await seen(),p=await where([mid[0]+60,mid[1],mid[2]]);
 await page.mouse.click(p.x,p.y);await until(seen,([n,chosen])=>{assert.equal(chosen,1);if(three)assert.ok(n>picks,'the click picks');},'click on an arrow');assert.deepEqual(await model(page),before);}
 // A joined beam takes the member ends that meet it along; a column stays plumb.
 const beam=[3000,4000,4500];await pick(page,await where(beam));const before=await model(page);await apply(page,'Move',['0','-500']);await until(()=>model(page),m=>{const s=shifts(before,m);assert.deepEqual(s[steel.L2],both([0,-500,0]));assert.deepEqual(s[steel.C2],both([0,-500,0]));assert.equal(s[steel.C1],undefined);},'frame follows');
 await page.keyboard.press('Control+z');await until(()=>model(page),m=>assert.deepEqual(m,before),'frame undo');
 // The end of the secondary beam, by its dot.
 await pick(page,await where([1500,2000,4500]));await step(async()=>drag(page,await where([6000,2000,4500]),await where([4500,2000,4500])),{[steel.S1]:[[0,0,0],[-1500,0,0]]},'end');
 done(width+' px, '+(three?'3D Edit':'Smart 2D Model')+': pipe, guide and beam move by drag, arrow and typed value; the frame follows');
 assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);await context.close();
}
try{
 const only=process.argv.indexOf('--width'),widths=only<0?[1100,1440,1920]:[Number(process.argv[only+1])];
 for(const w of widths){await drawing(w);await modelling(w,false);await modelling(w,true);}
}finally{await browser.close();site.close();}
