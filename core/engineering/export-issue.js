import {PCD_REVISION} from '../../data/catalogue/source-pin.js';

const blockBytes=4*1024*1024;
const losses={
  PROJECT:['External references require their source or a saved project asset.','Review and inventory receipts are separate local files.'],
  UXML:['Project class packs, edit history and review receipts are carried separately.','Receiver handling of support restraints, authored links and visual-only geometry must be checked.','Vessel and dimension shapes are snapshots. Use the native project to retain live head, saddle and dimension references.'],
  PCF:['Project class packs, edit history, detailed restraint parameters and quantity evidence are carried separately.','Only supported piping components and attributes transfer. Use the native project for vessel heads, saddle hardware and associative dimensions.'],
  DXF:['Drawing geometry transfers. Native route ownership, connections, class evidence, restraints and MTO are carried separately.','Dimensions are editable line and text snapshots. Vessel mesh transfer depends on the physical mesh export settings.'],
};
export const exportFormatLosses=format=>losses[format]||[];

// Standard browser SHA-256 in bounded chunks, including for large UXML files.
export async function exportContentDigest(blob,{signal,crypto=globalThis.crypto}={}){
  const blocks=Math.ceil(blob.size/blockBytes),hashes=new Uint8Array(blocks*32);
  for(let i=0;i<blocks;i++){
    signal?.throwIfAborted();
    const bytes=await blob.slice(i*blockBytes,(i+1)*blockBytes).arrayBuffer();
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),i*32);
  }
  signal?.throwIfAborted();
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',hashes));
  return {algorithm:'SHA-256 of concatenated SHA-256 block digests',blockBytes,
    hex:[...digest].map(byte=>byte.toString(16).padStart(2,'0')).join('')};
}

export function issueFindings(review,clearance){
  const rows=review.checks.filter(check=>check.count>0);
  const overlaps=clearance?.overlapCount||0,missing=clearance?.missingOD||0;
  return [...rows,...(overlaps?[{id:'clearance.PIPE_OVERLAP',label:'Pipe envelope overlaps',count:overlaps}]:[]),
    ...(clearance?.excludedPipes?[{id:'clearance.EXCLUDED',label:'Invalid spans excluded from clearance',count:clearance.excludedPipes}]:[]),
    ...(missing?[{id:'clearance.MISSING_ENVELOPE',label:'Pipe envelopes with missing physical dimensions',count:missing}]:[]),
    ...(clearance?.omitted?[{id:'clearance.OMITTED',label:'Clearance finding details beyond the report limit',count:clearance.omitted}]:[])];
}

export function makeIssueReceipt({id,stamp,review,clearance,inventory,exceptionNotes={},artifacts=[],date=new Date(),reviewed=false}){
  if(reviewed&&(!clearance?.complete||clearance.revision!==stamp.revision||
    !Number.isFinite(clearance.coveredPipes)||clearance.coveredPipes+(clearance.excludedPipes||0)<(review.topology?.pipeCount||0))){
    throw Error('Complete pipe clearance on this model revision before issuing');
  }
  const checks=issueFindings(review,clearance);
  const exceptions=checks.map(check=>({...check,reason:String(exceptionNotes[check.id]||'').trim()}));
  if(reviewed&&exceptions.some(row=>!row.reason))throw Error('Record a disposition for every listed exception');
  if(reviewed&&!artifacts.length)throw Error('A reviewed issue requires the actual export artifact');
  return {schemaVersion:1,id,state:reviewed?'REVIEWED_ISSUE':'DRAFT_REVIEW',createdAt:date.toISOString(),project:stamp,format:review.format,
    catalogueRevision:PCD_REVISION,classPins:review.classPins,checks,exceptions,
    topology:review.topology,classValidation:review.classValidation,drafting:review.drafts,findings:review.findings,
    clearance:clearance||{complete:false},quantities:inventory?{basis:'Authored model · known-item subtotals',occurrences:inventory.componentCount,
      pipeLengthMm:inventory.pipeLengthMm,unresolvedOccurrences:inventory.unresolved,supports:inventory.supports.length,
      knownTotals:inventory.quantities}:null,formatLosses:exportFormatLosses(review.format),artifacts};
}
