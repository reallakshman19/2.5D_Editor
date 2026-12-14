// Actual pointer input, source selection and subsequent RAF, not GPU presentation.
import {installNativePointerProfile} from './native-pointer-profile.mjs';
export async function measureNativePointerSelection(page,view,count){
 const setup=await page.evaluate(async view=>{
  const shell=window.__viewerShell,r=view==='3D'?window.__threeEdit.renderer:shell.renderer,T=r.getThree(),s=shell.getCadSession(),chosen=s.document.entities.slice(0,2),frame=()=>new Promise(requestAnimationFrame);
  shell.setSharedSelection([],null);r.setView('plan');const box=new T.Box3();for(const e of chosen)for(const p of [e.geometry.start,e.geometry.end])box.expandByPoint(new T.Vector3(p.x,p.y,p.z));r._fitCameraToSphere(box.getBoundingSphere(new T.Sphere()),'plan');r.renderNow();await frame();await frame();
  const canvas=r._renderer.domElement,rect=canvas.getBoundingClientRect(),attempts=[];
  const points=chosen.map(e=>{const a=e.geometry.start,b=e.geometry.end;for(const f of [.5,.35,.65,.2,.8]){const n=r.projectWorldToNdc(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,a.z+(b.z-a.z)*f);if(!n)continue;const x=Math.round(rect.left+(n.x+1)*rect.width/2),y=Math.round(rect.top+(1-n.y)*rect.height/2),top=document.elementFromPoint(x,y),hit=rect.width>0&&rect.height>0?r.pick((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2):null,id=hit?.comp?.sourceEntityId??hit?.comp?.id;attempts.push({expected:e.id,actual:id??null,x,y,top:top?.tagName,topId:top?.id,topClass:String(top?.className??''),canvas:top===canvas});if(top===canvas&&id===e.id)return {id:e.id,x,y};}return null;});
  return {points,attempts,rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},selected:shell.getSharedSelection()};
 },view);
 const samples=[];const fail=(failure,extra={})=>({view,count:samples.length,failure,setup,samples,...extra});
 if(setup.points.length!==2||setup.points.some(p=>!p)||setup.selected.length)return fail('Canvas preflight did not establish two distinct selectable targets');
 await page.evaluate(installNativePointerProfile,view);
 try{for(let i=0;i<count;i++){
  const target=setup.points[i%2];
  await page.evaluate(({view,id})=>{
   const shell=window.__viewerShell,r=view==='3D'?window.__threeEdit.renderer:shell.renderer,canvas=r._renderer.domElement;window.__nativePointerReceipt=null;window.__nativePointerEvent=null;
   window.__nativePointerAbort?.abort();const controller=new AbortController();window.__nativePointerAbort=controller;
   document.addEventListener('pointerdown',event=>{const t=performance.now();window.__nativePointerProfile.begin();window.__nativePointerEvent={x:event.clientX,y:event.clientY,target:event.target?.tagName,targetId:event.target?.id,targetClass:String(event.target?.className??''),canvas:event.target===canvas,before:shell.getSharedSelection()};if(event.target!==canvas){window.__nativePointerReceipt={failure:'pointer hit noncanvas element',id};return;}const observe=()=>{if(controller.signal.aborted)return;const now=performance.now(),selected=shell.getSharedSelection();if(selected.length===1&&selected[0]===id){requestAnimationFrame(()=>{if(controller.signal.aborted)return;const final=shell.getSharedSelection();window.__nativePointerReceipt=final.length===1&&final[0]===id?{inputToObservedSelectionMs:now-t,inputToObservedFrameMs:performance.now()-t,id,stages:window.__nativePointerProfile.finish()}:{failure:'selection changed before subsequent frame',selected:final,id};});}else if(now-t<3000)requestAnimationFrame(observe);else window.__nativePointerReceipt={failure:'wrong selection',selected,id};};requestAnimationFrame(observe);},{capture:true,once:true,signal:controller.signal});
  },{view,id:target.id});
  try{await page.mouse.click(target.x,target.y);await page.waitForFunction(()=>!!window.__nativePointerReceipt,null,{timeout:6000,polling:50});const row=await page.evaluate(()=>window.__nativePointerReceipt);if(row.failure||row.id!==target.id)return fail(row.failure||'Wrong receipt identity',{row,event:await page.evaluate(()=>window.__nativePointerEvent)});samples.push(row);}catch(e){return fail(e.message,{event:await page.evaluate(()=>window.__nativePointerEvent).catch(()=>null)});}finally{await page.evaluate(()=>window.__nativePointerAbort?.abort()).catch(()=>{});}
 }
 const values=samples.map(x=>x.inputToObservedFrameMs).sort((a,b)=>a-b);return {view,count:samples.length,p50:values[Math.ceil(values.length*.5)-1],p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1),samples,setup};
 }finally{await page.evaluate(()=>window.__nativePointerProfile?.dispose()).catch(()=>{});}
}
