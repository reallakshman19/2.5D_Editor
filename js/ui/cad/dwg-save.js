import {DWG_VERSIONS,sha256} from '../../../formats/dwg/probe.js';
import {createDwgClient} from '../../../runtime/dwg/client.js';
import {ownWorkspaceDialog} from '../workspace-overlay-lifecycle.js';
export function downloadBytes(bytes,name,type='application/octet-stream'){
  const url=URL.createObjectURL(new Blob([bytes],{type}));
  try{const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
}
export function chooseDwgSave(session,status,{exportDxf}={}){
  const doc=session.document;if(!doc)return;
  const source=session.dwgBinding,documentId=doc.id;
  const dialog=document.createElement('dialog');
  dialog.className='engineering-dialog engineering-dialog--compact';
  dialog.setAttribute('aria-label','Save DWG As');
  const title=document.createElement('h3');title.textContent='Save DWG As';dialog.append(title);
  const note=document.createElement('p');note.textContent='Choose an output. DWG encoding runs a compatibility check before offering the copy.';dialog.append(note);
  const base=String(session.sourceName||'drawing').replace(/\.(dwg|dxf)$/i,'');
  const quickOptions = document.createElement('div');
  if(source){
    const original=document.createElement('button');original.type='button';original.textContent='Download Original (unchanged)';
    original.onclick=()=>downloadBytes(source.file,base+'.dwg');
    quickOptions.append(original);
  }
  if(exportDxf){
    const dxf=document.createElement('button');dxf.type='button';dxf.textContent='Export edited DXF';
    dxf.onclick=async()=>{
      if(session.document?.id!==documentId){note.textContent='Drawing changed. Reopen Save DWG As.';return;}
      dxf.disabled=true;
      try{
        const result=await exportDxf();
        if(dialog.open&&result&&result.delivery!=='download-failed')dialog.close();
        else if(dialog.open)note.textContent='DXF export could not be delivered. Check the drawing status.';
      }catch(error){if(dialog.open)note.textContent=error.message;}
      finally{dxf.disabled=false;}
    };
    quickOptions.append(dxf);
  }
  dialog.append(quickOptions);
  const select=document.createElement('select');select.setAttribute('aria-label','DWG target version');
  for(const v of DWG_VERSIONS){const option=document.createElement('option');option.value=v;option.textContent=v;select.append(option);}
  select.value=source?.version||doc.source.acadVersion||'';dialog.append(select);
  const mode=document.createElement('select');mode.setAttribute('aria-label','DWG save method');
  for(const [value,label] of (source?[['patch','Native patch (supported changes only)'],['typed-native','Typed native reconstruction copy (graph may change)'],['typed-convert','Typed full drawing conversion copy (graph may change)'],['convert','Experimental full DXF conversion copy'],['simple','Simple model geometry copy (new handles/layer 0)']]:[['simple','Simple model geometry copy (new handles/layer 0)'],['convert','Experimental full DXF conversion copy'],['typed-convert','Typed full drawing conversion copy (graph may change)']])){
    const option=document.createElement('option');option.value=value;option.textContent=label;mode.append(option);
  }dialog.append(mode);
  const action=document.createElement('button');action.textContent='Encode DWG and verify';dialog.append(action);
  const cancel=document.createElement('button');cancel.textContent='Cancel';dialog.append(cancel);
  const report=document.createElement('button');report.textContent='Download compatibility report';report.hidden=true;dialog.append(report);
  const output=document.createElement('button');output.textContent='Download unverified DWG copy';output.hidden=true;dialog.append(output);
  let client=null, receipt=null;
  dialog.addEventListener('close',()=>{client?.cancel();dialog.remove();},{once:true});
  cancel.onclick=()=>dialog.close();
  action.onclick=async()=>{
    action.disabled=true;output.hidden=true;report.hidden=true;receipt=null;
    try{
      if(session.document?.id!==documentId)throw Error('Drawing changed; reopen Save DWG As');
      if(!DWG_VERSIONS.includes(select.value))throw Error('Choose a target DWG version');
      const snapshot=session.authority.save(),version=select.value;
      note.textContent='Encoding captured revision '+snapshot.revision+'…';
      const patch=source&&['patch','typed-native'].includes(mode.value);
      const op=mode.value==='typed-native'?'typed-apply':mode.value==='typed-convert'?'typed-create':patch?'apply':mode.value==='simple'?'create-simple':'create';
      client??=createDwgClient();
      receipt=await client.run(op,patch?{
        bytes:await source.file.arrayBuffer(),sourceSha256:source.sourceSha256,
        originalProjection:source.projection,editedProjection:snapshot.bytes,version,
      }:{bytes:snapshot.bytes,version},{generation:session._generation,revision:snapshot.revision});
      // The encoder input can be a DXF projection, not the source DWG.
      // Keep both byte identities and the captured revision in the receipt.
      receipt.lineage={inputKind:patch?'DWG_BINARY':'DXF_PROJECTION',inputSha256:receipt.sourceSha256??(patch?source.sourceSha256:null),
        originalDwgSha256:source?.sourceSha256??null,capturedProjectionSha256:await sha256(snapshot.bytes),capturedRevision:snapshot.revision};
      if(!dialog.open)return;
      if(session.document?.id!==documentId)throw Error('Save superseded by document switch');
      report.hidden=false;
      report.onclick=()=>downloadBytes(JSON.stringify({...receipt,bytes:undefined,inventory:undefined},null,2),base+'-dwg-report.json','application/json');
      const verification=receipt.editVerification;
      if(verification?.status==='failed'||verification?.status==='unavailable'){
        const failure=verification.firstFailure;
        const details=failure?' '+failure.entityType+' '+failure.handleHex+' ('+failure.field+'): '+failure.message+'.':'';
        note.textContent='Native edit verification failed.'+details+' Original and edits retained. Download the compatibility report for details.';
        return;
      }
      if(receipt.requiresConversion){note.textContent='Some edits cannot be patched without loss. Choose explicit conversion copy or Export DXF. '+receipt.issues.length+' issues.';return;}
      if(!receipt.bytes?.byteLength||(patch&&!['verified','no-edits'].includes(verification?.status)))throw Error('No downloadable DWG with verified edit readback');
      note.textContent=(receipt.codec==='libredwg-native-recovery'?'Typed reconstruction unavailable; native encoder recovered a newly encoded binary with self-read only. ':receipt.verification==='separate-codec-geometry-readback'?'Geometry copy reopened with a separate codec; native objects not retained. ':receipt.verification==='separate-codec-typed-copy-readback'?'Typed reconstruction copy reopened by a separate codec; graph differences or omissions may exist. ':'Binary prepared; independent verification pending. ')+receipt.issues.length+' compatibility observations. Captured revision '+snapshot.revision+(session.document.contentStateId!==snapshot.contentStateId?'; newer edits retained.':'.');
      if(verification?.status==='verified')note.textContent+=' '+verification.verified+' requested field edits verified on readback.';
      if(receipt.writerReceipt){const w=receipt.writerReceipt,g=receipt.nativeGraphAudit;note.textContent+=' Encoded '+w.emittedEntities+' drawing entities from '+w.capturedEntities+' typed entities.'+(g?' Native object correspondence '+g.mapped+'/'+g.source+'.':'')+(w.emittedEntities===0?' WARNING: no drawing entities encoded; original retained.':'');}
      output.hidden=false;
      output.onclick=()=>{if(session.document?.id!==documentId){note.textContent='Document switched; output not delivered';return;}downloadBytes(receipt.bytes,base+'-'+version+'.dwg');status('DWG copy download requested; original and edits retained','active');};
    }catch(error){if(dialog.open){note.textContent=error.message+' — edits retained; Export DXF remains available.';status(note.textContent,'error');}}
    finally{action.disabled=false;}
  };
  document.body.append(dialog);ownWorkspaceDialog(dialog);dialog.showModal();
}
