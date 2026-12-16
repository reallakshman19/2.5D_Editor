// Supersession is not a stored acknowledgement. A known committing transaction
// retains its atomic publication, and unrelated drawings never cancel recovery.
export const recoverySuperseded=()=>Object.assign(Error('Recovery preparation superseded by a newer acknowledged revision'),{code:'CAD_RECOVERY_SUPERSEDED'});
const newer=(a,b)=>a.key===b.key&&a.documentId===b.documentId&&a.revision>b.revision;
export class RecoveryPublicationQueue{
 constructor(){this.pending=new Map();this.active=null;this.counts={stored:0,superseded:0,warning:0,coalesced:0};}
 enqueue(record){
  const prior=this.pending.get(record.key),active=this.active;
  if(prior){if(newer(prior,record))return false;this.counts.coalesced++;}
  if(active&&newer(active.record,record))return false;
  this.pending.set(record.key,record);
  if(active&&active.phase==='preparing'&&newer(record,active.record))active.controller.abort(recoverySuperseded());
  return true;
 }
 next(){if(this.active)throw Error('Recovery publication already active');const entry=this.pending.entries().next();if(entry.done)return null;const [key,record]=entry.value;this.pending.delete(key);return this.active={record,controller:new AbortController(),phase:'preparing'};}
 committing(job){if(this.active===job&&!job.controller.signal.aborted)job.phase='committing';}
 finish(job,outcome){if(this.active!==job)throw Error('Recovery publication identity differs');this.counts[outcome]++;this.active=null;}
 status(){const j=this.active;return {...this.counts,pending:[...this.pending.values()].map(r=>({key:r.key,revision:r.revision})),active:j?{key:j.record.key,revision:j.record.revision,phase:j.phase,aborted:j.controller.signal.aborted}:null};}
}
