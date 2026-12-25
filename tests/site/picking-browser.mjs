/**
 * Picking and moving the view with real mouse and keys, in Smart 2D and 3D Edit:
 * a rectangle (inside, touching, adding), Shift+click, double-click for the whole line or all alike steel,
 * Ctrl+A, Del for everything picked, the middle button, Space and drag, Alt and drag.
 *   node tests/site/picking-browser.mjs --site reports/site [--shots folder]
 */
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {openBrowser,openEditor,openProject,option,serve} from './harness.mjs';
import {lineAndFrame} from '../designer/files.mjs';
import {Person} from '../designer/person.mjs';

const site=await serve(option('--site','_site')),browser=await openBrowser({plain:true}),shots=option('--shots',null),done=text=>console.log('ok - '+text);
const {file,routes,engine}=await lineAndFrame(),rows=engine.getRoutes(),mark=r=>r.spec.custom?.['STEEL-MARK']||'';
const level=(r,z)=>r.nodes.every(n=>n.z===z),steelId=r=>'route:'+r.id+':seg:member',same=(a,b,what)=>assert.deepEqual([...a].sort(),[...b].sort(),what);
// The numbers wanted here come from the sketch of the frame, not from the picking code.
const cross=rows.filter(r=>/^B/.test(mark(r))&&r.nodes[0].x===r.nodes.at(-1).x),main=rows.filter(r=>/^B/.test(mark(r)));assert.equal(cross.length,10);assert.equal(main.length,26);
const L101=rows.find(r=>r.id==='L-101'),lineParts=[...L101.segments.map(s=>'route:L-101:seg:'+s.id),...L101.engineering.map(e=>e.id)];

async function journey(three){
 const {page,context,errors}=await openEditor(browser,site.url,{width:1440,height:900,deviceScaleFactor:shots?2:1});page.setDefaultTimeout(8000);await openProject(page,file,routes);
 const me=new Person(page),name=three?'3D Edit':'Smart 2D',at=p=>me.at(p,three);
 if(three){await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit?.renderer?._camera);await page.waitForTimeout(500);await page.evaluate(()=>window.__threeEdit.renderer.setView('plan'));}
 else{await page.keyboard.press('Escape');await page.locator('#hifi-btn-fit-main').click();}
 await page.waitForTimeout(500);
 const camera=()=>page.evaluate(three=>{const r=three?window.__threeEdit.renderer:window.__viewerShell.renderer,c=r._camera,q=c.quaternion;return {at:[c.position.x,c.position.y,c.position.z].map(v=>+v.toFixed(4)),turn:[q.x,q.y,q.z,q.w].map(v=>+v.toFixed(4)),zoom:c.zoom};},three);
 const wait=(want,what)=>me.until(()=>me.picked(),ids=>{same(ids,want,name+': '+what);},what);

 // To the left: everything it touches. One action for ten beams, and the branch beside them.
 // In perspective the top beams are drawn further out than their feet.
 const across=async()=>[{x:(await at([24250,7500,8000])).x,y:(await at([0,7500,0])).y},{x:(await at([-250,6700,8000])).x,y:(await at([0,6700,0])).y}];
 const [a,b]=await across();let before=me.actions;
 await me.move(a);await page.mouse.down();await me.move(b,8);if(shots)await page.screenshot({path:shots+'/rectangle-'+(three?'3d':'2d')+'.png'});await page.mouse.up();me.count('drag');
 await wait(cross.map(steelId),'touching picks the cross beams');assert.equal(me.actions-before,1);
 // To the right: only what is fully inside. Shift adds it to what is picked.
 const c=await at([17300,2750,4500]),d=await at([23700,4750,4500]),inside=L101.engineering.filter(e=>e.id==='S-5').map(e=>e.id);
 const tail=L101.segments.filter(s=>{const n=id=>L101.nodes.find(n=>n.id===id);return [s.from,s.to].every(id=>n(id).x>17400);}).map(s=>'route:L-101:seg:'+s.id),bends=L101.engineering.filter(e=>e.type==='ELBOW'&&Object.values(e.ports).every(id=>L101.nodes.find(n=>n.id===id).x>17400)).map(e=>e.id);
 await me.drag(c,d,{keys:['Shift']});await wait([...cross.map(steelId),...inside,...tail,...bends],'Shift adds what is inside');
 // Shift+click takes one away and puts it back.
 const one=cross.filter(r=>r.nodes[0].x===18000&&level(r,8000)).map(steelId),on=await at([18000,7000,8000]),all=[...cross.map(steelId),...inside,...tail,...bends];
 await me.click(on,{keys:['Shift']});await wait(all.filter(id=>!one.includes(id)),'Shift+click takes one away');await me.click(on,{keys:['Shift']});await wait(all,'and puts it back');
 await me.click(await at([3000,-1500,0]));await wait([],'a click beside everything lets go');done(name+': rectangle to both sides, Shift, one by one');

 // Double-click: the whole line; for steel everything of the same kind and section.
 before=me.actions;await me.double(await at([3900,0,2500]));await wait(lineParts,'double-click picks the whole line');assert.equal(me.actions-before,1);
 await me.until(()=>me.status(),t=>assert.match(t,/24 parts of L-101: 10 pipes, 6 elbows, 5 supports, 2 gate valves, 1 tee/),'the words for it');
 if(shots)await page.screenshot({path:shots+'/whole-line-'+(three?'3d':'2d')+'.png'});
 await me.key('Escape');await wait([],'Esc lets go');await me.double(await at([18000,7300,8000]));await wait(main.map(steelId),'double-click picks all beams alike');
 await me.until(()=>me.status(),t=>assert.match(t,/26 beams picked/),'the words for it');done(name+': double-click picks the whole line, or all alike beams');

 // Del takes everything that is picked, in one step.
 await me.key('Escape');await wait([],'Esc lets go');const start=await me.model();await me.double(await at([3900,0,2500]));await wait(lineParts,'whole line');
 await me.drag(...await across(),{keys:['Shift']});await me.until(()=>me.picked(),ids=>assert.equal(ids.length,lineParts.length+10),'line and beams');
 await me.key('Delete');const left=await me.until(()=>me.model(),m=>assert.equal(m.routes.length,start.routes.length-11),'one step deletes the line and ten beams');assert.equal(left.routes.some(r=>r.id==='L-101'),false);
 await me.key('Control+z');await me.until(()=>me.model(),m=>assert.ok(isDeepStrictEqual(m,start)),'undo');done(name+': Del and one undo step for 34 parts');
 await me.key('Control+a');await me.until(()=>me.picked(),ids=>assert.ok(ids.length>=lineParts.length+68),'Ctrl+A');await me.key('Escape');await wait([],'Esc lets go');

 // The view: middle button or Space moves it, nothing gets picked by that.
 let view=await camera();const p=await at([3000,-1500,0]),q={x:p.x+90,y:p.y-60};
 await me.drag(p,q,{button:'middle',name:'middle drag'});await me.until(camera,v=>{assert.notDeepEqual(v.at,view.at);assert.deepEqual(v.turn,view.turn);},'middle button moves the view');await page.waitForTimeout(500);view=await camera();
 await me.drag(p,q,{keys:['Space']});await me.until(camera,v=>{assert.notDeepEqual(v.at,view.at);assert.deepEqual(v.turn,view.turn);},'Space moves the view');same(await me.picked(),[],'nothing picked');await page.waitForTimeout(500);
 if(three){
  for(const [what,o] of [['Alt and drag',{keys:['Alt']}],['Shift and middle drag',{button:'middle',keys:['Shift']}]]){view=await camera();await me.drag(p,q,o);await me.until(camera,v=>assert.notDeepEqual(v.turn,view.turn),what+' turns the view');await page.waitForTimeout(500);}
  // Turned view: a rectangle around everything still picks everything.
  await page.evaluate(()=>window.__threeEdit.renderer.setView('iso-ne'));await page.waitForTimeout(500);const box=await page.evaluate(()=>{const r=window.__threeEdit.renderer._renderer.domElement.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};});
  await me.drag({x:box.right-4,y:box.bottom-4},{x:box.left+4,y:box.top+90});await me.until(()=>me.picked(),ids=>assert.ok(ids.length>=lineParts.length+68,String(ids.length)),'everything in a turned view');
 }
 done(name+': middle button, Space'+(three?', Alt':'')+' and the view');assert.deepEqual(errors,[]);await context.close();
}
try{await Promise.all([journey(false),journey(true)]);}finally{await browser.close();site.close();}
