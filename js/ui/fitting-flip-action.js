export function appendFittingFlip(root,{engine,model,routeId,record,current,onPreview,onChange,publish}){
 if(!['TEE','REDUCER'].includes(record.type)||!record.ports?.runIn||!record.ports?.runOut||!record.payload?.catalogueRecordId)return;
 const button=(text,fn)=>{
  const node=document.createElement('button');node.type='button';node.textContent=text;node.onclick=fn;return node;
 };
 const label=record.type==='TEE'?'tee branch 180°':'reducer ends';
 let prepared=false,busy=false;
 const command={type:'flipWeldedFitting',routeId,fittingId:record.id};
 const preview=button('Preview flip '+label,async()=>{
  if(!current()||busy)return;
  busy=true;apply.disabled=preview.disabled=true;prepared=false;
  try{
   const result=await engine.previewNetwork(command);
   if(!current())return;
   if(!result.flip||!result.routes.length)throw Error(result.warnings?.join(' · ')||'The flip is blocked');
   const warnings=onPreview?.(model,result,routeId)||[];
   prepared=true;apply.disabled=false;
   const spanChanges=result.flip.affected.map(p=>(p.fromSize?'DN '+p.fromSize+' to DN '+p.toSize+' · ':'')+p.routeId+' / '+p.id);
   publish('notice',[result.routes.length+' changed routes',...spanChanges.slice(0,5),...result.warnings,...warnings].join(' · '));
  }catch(error){if(current())publish('warning',error.message);}
  finally{busy=false;preview.disabled=false;}
 });
 const apply=button('Apply flip '+label,async()=>{
  if(!current()||!prepared||busy)return;
  prepared=false;busy=true;apply.disabled=preview.disabled=true;
  try{
   const result=await engine.executeNetwork({...command,record:{at:new Date().toISOString(),what:record.type,change:'Flip '+label,count:1}},{isCurrent:current});
   if(!result?.applied)throw Error(result?.warnings?.join(' · ')||'Refresh the flip preview');
   publish('notice','Connected fitting flipped');onChange();
  }catch(error){if(current())publish('warning',error.message);}
  finally{busy=false;preview.disabled=false;}
 });
 apply.disabled=true;root.append(preview,apply);
}
