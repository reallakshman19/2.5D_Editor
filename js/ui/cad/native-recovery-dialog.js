import {openNativeRecoveryDb,listRecoveryRecords,readRecoveryRecord,deleteRecoveryRecord,recoveryEnabled,setRecoveryEnabled} from '../../../runtime/cad/native-recovery-journal.js';
import {ownWorkspaceDialog} from '../workspace-overlay-lifecycle.js';
import {drawingDirty} from '../../tabs/drawing-park.js';
import {mayCloseDrawing} from '../unsaved-work-dialog.js';
export async function showNativeRecoveryDialog({session,restore,mayClose,isDirty=()=>session.isDirty(),beginSourceIntent,status}){
 const dialog=document.createElement('dialog'),title=document.createElement('h3'),message=document.createElement('p'),select=document.createElement('select'),label=document.createElement('label'),enabled=document.createElement('input'),load=document.createElement('button'),remove=document.createElement('button'),close=document.createElement('button');
 dialog.className='engineering-dialog engineering-dialog--compact';title.textContent='Recover native DXF';message.textContent='Reading recovery snapshots…';select.setAttribute('aria-label','Native recovery snapshot');enabled.type='checkbox';enabled.checked=recoveryEnabled();label.append(enabled,' Keep recovery snapshots on this device');load.textContent='Restore DXF';remove.textContent='Delete snapshot';close.textContent='Close';dialog.append(title,label,message,select,load,remove,close);
 document.body.append(dialog);ownWorkspaceDialog(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});close.onclick=()=>dialog.close();dialog.showModal();
 async function withDb(run){const db=await openNativeRecoveryDb();try{return await run(db);}finally{db.close();}}
 async function refresh(){try{await session.recoveryJournal.whenIdle();const rows=await withDb(listRecoveryRecords);if(!dialog.open)return;select.replaceChildren();for(const row of rows){const o=document.createElement('option');o.value=row.key;o.textContent=row.sourceName+' · r'+row.revision+' · '+new Date(row.updatedAt).toLocaleString()+(row.dirty?' · unsaved':'')+(row.mode==='bytes'?' · bytes only':'');select.append(o);}message.textContent=rows.length?'Recovery restores a copy; original snapshots stay available.':'No native recovery snapshots stored.';load.disabled=remove.disabled=!rows.length;}catch(e){message.textContent=e.message;load.disabled=remove.disabled=true;}}
 enabled.onchange=()=>{try{setRecoveryEnabled(enabled.checked);message.textContent=enabled.checked?'Future native edits will be stored.':'Future recovery writes disabled; existing snapshots remain until deleted.';}catch(e){message.textContent=e.message;}};
 load.disabled=remove.disabled=true;
 load.onclick=async()=>{if(!select.value||isDirty()&&!await mayClose())return;const current=beginSourceIntent();load.disabled=remove.disabled=true;try{const row=await withDb(db=>readRecoveryRecord(db,select.value));if(!current()||!dialog.open)return;const result=await restore(row,()=>current()&&dialog.open);if(result&&dialog.open){dialog.close();status(row.warning||'Native DXF recovery restored at revision '+row.revision,row.warning?'active':'ok');}}catch(e){if(dialog.open)message.textContent=e.message;}finally{if(dialog.open){load.disabled=remove.disabled=false;}}};
 remove.onclick=async()=>{if(!select.value||!globalThis.confirm('Delete selected local recovery snapshot?'))return;const key=select.value;try{if(key===session.recoveryRecordKey)session.recoveryRecordKey=null;await session.recoveryJournal.whenIdle();await withDb(db=>deleteRecoveryRecord(db,key));await refresh();}catch(e){message.textContent=e.message;}};
 await refresh();return dialog;
}

export function showCoordinatorRecovery(coordinator,beginSourceIntent){
 const ctx=coordinator._ctx,session=coordinator.session;if(!ctx)return;
 return showNativeRecoveryDialog({session,beginSourceIntent,isDirty:()=>drawingDirty(coordinator),mayClose:()=>mayCloseDrawing(coordinator),status:ctx.setViewerStatus,restore:async(row,current)=>{
  const result=await session.restoreRecovery(row,{isCurrent:()=>coordinator._ctx===ctx&&current()});
  if(coordinator._ctx!==ctx||coordinator.session!==session||session.document!==result.document)return null;
  const ids=session.selectionManager.getIds(),published=coordinator._publishOpenedDxf(result,row.sourceName);
  if(ids.length)coordinator._applySelection(ids.map(id=>session.getEntity(id)).filter(Boolean),'Recovered native selection');
  coordinator._syncDirtyIndicator();return published;
 }});
}
