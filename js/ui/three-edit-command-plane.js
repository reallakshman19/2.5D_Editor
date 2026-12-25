// Presentation command registry; authority and transaction history stay in existing engines.
export function createThreeEditCommandPlane(publish,context=()=> ''){
 const entries=new Map(),pending=new Set(),latest=new Map();let sequence=0;
 const emit=r=>{const receipt={...r,sequence:++sequence};latest.set(r.id,receipt);publish(receipt);return receipt;};
 const result=(id,kind,message)=>({id,kind,message});
 // Undo and redo are steps: pressed quickly, every press counts, one after the other.
 let steps=Promise.resolve();const isStep=id=>/^3d\.(undo|redo)$/.test(id);
 const describe=id=>{const entry=entries.get(id);return {id,label:entry?.element?.textContent||entry?.label||id,advisory:entry?context(id)||'':'Unknown command',running:pending.has(id)};};
 const refresh=()=>{for(const [id,e] of entries){if(!e.element)continue;const d=describe(id);e.element.title=d.advisory||d.label;e.element.setAttribute('aria-busy',String(d.running));if(d.advisory)e.element.setAttribute('aria-description',d.advisory);else e.element.removeAttribute('aria-description');}};
 async function run(id){
  if(!entries.has(id)){const r=result(id,'error','Unknown command: '+id);return emit(r);}
  if(pending.has(id)){const r=result(id,'notice','Command already running: '+id);return emit(r);}
  pending.add(id);refresh();
  try{const raw=entries.get(id).handler(),value=raw&&typeof raw.then==='function'?await raw:raw;const r=value?.kind&&typeof value.message==='string'?result(id,value.kind,value.message):result(id,'invoked','');return emit(r);}
  catch(e){const r=result(id,'error',e instanceof Error?e.message:String(e));return emit(r);}
  finally{pending.delete(id);refresh();}
 }
 return {
  register(id,handler,element=null,label=null){if(entries.has(id))throw Error('Duplicate command '+id);entries.set(id,{handler,element,label});},
  replace(id,handler){if(!entries.has(id))throw Error('Unknown command '+id);entries.get(id).handler=handler;},
  describe,refresh,lastResult:id=>latest.has(id)?{...latest.get(id)}:null,list:()=>[...entries.keys()].map(describe),
  dispatch(id){return isStep(id)&&entries.has(id)?steps=steps.then(()=>run(id)):run(id);}
 };
}
export const commandId=label=>'3d.'+label.toLowerCase().replace(/[^a-z0-9]+/g,'-');
