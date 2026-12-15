import {SessionErrorCode} from './session-envelope.js';
const stale=()=>Object.assign(Error('Render view superseded'),{code:SessionErrorCode.STALE_REVISION});
const invalid=()=>Object.assign(Error('Invalid render view projection'),{code:SessionErrorCode.INVALID_ENVELOPE});
const freeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const v of Object.values(value))freeze(v);Object.freeze(value);}return value;};
const header=({sourceDocument,bounds,stats,layers,diagnostics})=>({sourceDocument,bounds,stats,layers,diagnostics});
/** Renderer-facing, immutable read model. The worker remains the sole writer.
 * Keep the previous complete projection until a consistent new one is ready.
 * No native entity objects or command history travel through this API.
 */
export class RevisionedRenderView {
 constructor(client){this.client=client;this.view=null;this.slots=new Map();this.ticket=0;}
 invalidate(){this.ticket++;this.view=null;this.slots.clear();}
 async refresh(limit){
  const c=this.client,ticket=++this.ticket,generation=c.generation,documentId=c.documentId,revision=c.currentRevision;
  const current=()=>{if(ticket!==this.ticket||generation!==c.generation||documentId!==c.documentId||revision!==c.currentRevision)throw stale();};
  const check=row=>{current();if(row.documentId!==documentId||row.sourceRevision!==revision)throw stale();};
  const prior=this.view;
  if(prior?.documentId===documentId&&prior.generation===generation){
   if(prior.sourceRevision===revision)return prior;
   const patch=await c.query('RENDER_PATCH',{fromRevision:prior.sourceRevision,revision});check(patch);
   if(!patch.full){
    if(patch.unchanged)return prior;
    const rows=prior.primitives.slice(),seen=new Set();
    if(!Array.isArray(patch.primitives)||!patch.primitives.length)throw invalid();
    for(const row of patch.primitives){const slot=this.slots.get(row.id);
     if(slot===undefined||seen.has(slot)||rows[slot].sourceEntityId!==row.sourceEntityId)throw invalid();
     seen.add(slot);rows[slot]=freeze(row);
    }
    current();return this.view=freeze({...header(patch),documentId,sourceRevision:revision,generation,primitives:rows,publication:'patch',changedCount:seen.size});
   }
  }
  const rows=[],slots=new Map();let meta,total;
  for await(const page of c.renderPages(limit)){
   check(page);
   if(page.offset!==rows.length||!Array.isArray(page.primitives)||!Number.isSafeInteger(page.total)||page.total<0)throw invalid();
   if(meta===undefined){meta=header(page);total=page.total;}
   if(total!==page.total||rows.length+page.primitives.length>total)throw invalid();
   for(const row of page.primitives){if(slots.has(row.id))throw invalid();slots.set(row.id,rows.length);rows.push(freeze(row));}
  }
  current();if(!meta||rows.length!==total)throw invalid();
  this.slots=slots;return this.view=freeze({...meta,documentId,sourceRevision:revision,generation,primitives:rows,publication:'pages',changedCount:rows.length});
 }
}
