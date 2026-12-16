// Durable manifest + compact baseline + append-only acknowledged receipt parts.
// Parts use compound IndexedDB keys, never user-visible recovery keys. A full
// checkpoint replaces the manifest and garbage-collects its parts atomically.
export const INCREMENTAL_RECOVERY_MODE='incremental-checkpoint';
const format='native-recovery-chain/v1';
const same=(a,b)=>a?.documentId===b?.documentId&&a?.revision===b?.revision&&a?.contentStateId===b?.contentStateId;
const validIdentity=p=>typeof p?.documentId==='string'&&typeof p.contentStateId==='string'&&Number.isSafeInteger(p.revision)&&p.revision>=0;
const fail=()=>Error('Invalid incremental native recovery custody');
const partKey=(m,part)=>['native-recovery-part/v1',m.key,m.baselineId,part];
export function isIncrementalRecovery(m){return m?.mode===INCREMENTAL_RECOVERY_MODE;}
function validateManifest(m){
 if(!isIncrementalRecovery(m)||m.chainSchema!==format||typeof m.key!=='string'||!m.key||typeof m.baselineId!=='string'||!m.baselineId||!validIdentity(m)||!validIdentity(m.base)||m.base.documentId!==m.documentId||!Number.isSafeInteger(m.receiptCount)||m.receiptCount<1||m.base.revision+m.receiptCount!==m.revision)throw fail();
 return m;
}
export function incrementalPartKeys(manifest){if(!isIncrementalRecovery(manifest))return [];const m=validateManifest(manifest);return [partKey(m,'baseline'),...Array.from({length:m.receiptCount},(_,i)=>partKey(m,i))];}
function validateChain(record){
 const c=record?.chain,b=c?.baseline,rs=c?.receipts;
 if(typeof record?.key!=='string'||!record.key||!validIdentity(record)||typeof c?.baselineId!=='string'||!c.baselineId||!validIdentity(b)||b.schema!=='native-authority-checkpoint/v1'||b.documentId!==record.documentId||!b.source||!Array.isArray(b.nodes)||!Array.isArray(rs)||!rs.length)throw fail();
 let prior=b;
 for(const {packet:p,result:r,kind} of rs){
  if(!validIdentity(p)||!same(p.sparse?.base,prior)||p.sparse.kind!==kind||!['execute','undo','redo'].includes(kind)||p.documentId!==b.documentId||p.revision!==prior.revision+1||p.revision!==r?.sourceRevision||p.contentStateId!==r.contentStateId||p.tokenCount!==b.tokenCount||p.byteLength!==b.byteLength||!Array.isArray(p.nodes)||!r.changeSet?.affectedIds?.length||r.changeSet.added?.length||r.changeSet.deleted?.length||r.changeSet.resources?.length)throw fail();
  prior=p;
 }
 if(!same(prior,record))throw fail();return c;
}
/** Plan only acknowledged source custody. Baseline ID is tied to the actual
 * retained immutable checkpoint object, not merely its revision number. */
export function planIncrementalRecovery(record,previous){
 const c=validateChain(record),{baseline:b,receipts:rs,baselineId}=c;
 if(previous&&(previous.documentId!==record.documentId||previous.revision>record.revision||previous.revision===record.revision&&previous.contentStateId!==record.contentStateId))throw Error('Native recovery revision conflict');
 const {chain,incrementalRecovery,...metadata}=record;
 const manifest={...metadata,mode:INCREMENTAL_RECOVERY_MODE,chainSchema:format,baselineId,base:{documentId:b.documentId,revision:b.revision,contentStateId:b.contentStateId},receiptCount:rs.length};
 validateManifest(manifest);
 let start=0,reuse=false;
 if(isIncrementalRecovery(previous)){
  validateManifest(previous);
  if(previous.baselineId===baselineId){
   if(!same(previous.base,b)||previous.receiptCount>rs.length||!same(previous,rs[previous.receiptCount-1].packet))throw fail();
   start=previous.receiptCount;reuse=true;
  }
 }
 const puts=[];
 if(!reuse)puts.push({key:partKey(manifest,'baseline'),kind:'baseline',value:b});
 for(let i=start;i<rs.length;i++)puts.push({key:partKey(manifest,i),kind:'receipt',value:rs[i]});
 return {manifest,puts,removals:reuse?[]:incrementalPartKeys(previous),reusedBaseline:reuse,appendedReceipts:rs.length-start};
}
export function assembleIncrementalRecovery(manifest,parts){
 const m=validateManifest(manifest),keys=incrementalPartKeys(m);
 if(!Array.isArray(parts)||parts.length!==keys.length)throw fail();
 for(let i=0;i<keys.length;i++)if(!parts[i]||JSON.stringify(parts[i].key)!==JSON.stringify(keys[i])||parts[i].kind!==(i?'receipt':'baseline'))throw fail();
 const row={...m,chain:{baselineId:m.baselineId,baseline:parts[0].value,receipts:parts.slice(1).map(p=>p.value)}};
 const c=validateChain(row);if(!same(c.baseline,m.base))throw fail();return row;
}
