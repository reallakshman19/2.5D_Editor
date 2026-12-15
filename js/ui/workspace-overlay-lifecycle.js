// Ownership only. Existing controllers retain their own state and disposal.
export function createWorkspaceOverlayRegistry(){
 const entries=new Map();
 function register(owner,key,{close,isOpen,contains}){
  const record={owner,key,close,isOpen,contains};entries.set(key,record);
  return ()=>{if(entries.get(key)===record)entries.delete(key);};
 }
 function retire(record,reason){
  if(entries.get(record.key)!==record)return false;
  entries.delete(record.key);if(!record.isOpen())return false;
  record.close(reason);return true;
 }
 function closeOwner(owner,reason='workspace-switch'){
  const errors=[];let count=0;
  for(const record of [...entries.values()].reverse())if(record.owner===owner){try{if(retire(record,reason))count++;}catch(error){errors.push({key:record.key,error});}}
  return {count,errors};
 }
 function closeFocused(owner,target){
  for(const r of [...entries.values()].reverse())if(r.owner===owner&&r.isOpen()&&r.contains?.(target))return retire(r,'escape');
  return false;
 }
 return {register,closeOwner,closeFocused,size:()=>entries.size};
}
export const workspaceOverlays=createWorkspaceOverlayRegistry();
export function activeWorkspace(){return document.getElementById('hifi-panel-three-edit')?.classList.contains('active')?'threeEdit':document.getElementById('hifi-panel-viewer')?.classList.contains('active')?'viewer':'debug';}
export function ownWorkspaceDialog(dialog,close=()=>dialog.close(),owner=activeWorkspace()){
 const release=workspaceOverlays.register(owner,dialog,{close,isOpen:()=>dialog.isConnected&&dialog.open,contains:target=>dialog.contains(target)});
 dialog.addEventListener('close',release,{once:true});
 return release;
}
