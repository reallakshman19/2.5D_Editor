import assert from 'node:assert/strict';
// Measure actual Playwright pointer input, authoritative selection receipt and the
// next observed animation frame. This is NOT measured GPU presentation latency.
export async function measureNativePointerSelection(page,view,count){
 const points=await page.evaluate(async view=>{
  const shell=window.__viewerShell,t=window.__threeEdit,r=view==='3D'?t.renderer:shell.renderer,T=r.getThree(),s=shell.getCadSession(),chosen=[s.document.entities[0],s.document.entities[1]],{fitCameraToBox}=await import('/js/renderer/cad-camera-fit.js');
  shell.setSharedSelection([],null);r.setView('plan');const box=new T.Box3();for(const e of chosen)for(const p of [e.geometry.start,e.geometry.end])box.expandByPoint(new T.Vector3(p.x,p.y,p.z));fitCameraToBox(T,r,box,.65,{preserveOrientation:true});r.renderNow();
  const canvas=r._renderer.domElement,rect=canvas.getBoundingClientRect();return chosen.map(e=>{const a=e.geometry.start,b=e.geometry.end,n=r.projectWorldToNdc((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);return {id:e.id,x:rect.left+(n.x+1)*rect.width/2,y:rect.top+(1-n.y)*rect.height/2};});
 },view);
 const samples=[];
 for(let i=0;i<count;i++){
  const target=points[i%2];
  await page.evaluate(({view,id})=>{
   const shell=window.__viewerShell,r=view==='3D'?window.__threeEdit.renderer:shell.renderer,canvas=r._renderer.domElement;
   window.__nativePointerReceipt=null;
   canvas.addEventListener('pointerdown',()=>{const t=performance.now();const observe=()=>{const now=performance.now(),selected=shell.getSharedSelection();if(selected.length===1&&selected[0]===id){const selectedAt=now;requestAnimationFrame(()=>{const final=shell.getSharedSelection();window.__nativePointerReceipt=final.length===1&&final[0]===id?{inputToObservedSelectionMs:selectedAt-t,inputToObservedFrameMs:performance.now()-t,id}:{failure:'selection changed before subsequent frame',selected:final,id};});}else if(now-t<3000)requestAnimationFrame(observe);else window.__nativePointerReceipt={failure:'wrong selection',selected,id};};requestAnimationFrame(observe);},{capture:true,once:true});
  },{view,id:target.id});
  await page.mouse.click(target.x,target.y);await page.waitForFunction(()=>!!window.__nativePointerReceipt);
  const row=await page.evaluate(()=>window.__nativePointerReceipt);assert.ok(!row.failure,JSON.stringify(row));assert.equal(row.id,target.id);samples.push(row);
 }
 const values=samples.map(x=>x.inputToObservedFrameMs).sort((a,b)=>a-b);return {view,count:samples.length,p50:values[Math.ceil(values.length*.5)-1],p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1),samples};
}
