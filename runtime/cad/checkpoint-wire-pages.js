/** Checkpoint envelopes retain the original structured-clone values. Bounded
 * graph pages prevent a single massive postMessage clone on the UI thread.
 * A partially received checkpoint is never exposed to the native authority. */
const WIRE='native-checkpoint-pages/v1',PAGE_ENTRIES=2048;
function graphSlot(envelope){
 if(envelope?.payload?.checkpoint?.nodes)return ['payload','checkpoint','nodes'];
 if(envelope?.data?.kind==='full'&&envelope.data.packet?.nodes)return ['data','packet','nodes'];
 if(envelope?.data?.kind==='delta'&&envelope.data.changed)return ['data','changed'];
 if(envelope?.data?.schema==='native-authority-checkpoint/v1'&&envelope.data.nodes)return ['data','nodes'];
 return null;
}
const get=(value,path)=>path.reduce((v,k)=>v?.[k],value);
const replace=(value,path,rows)=>path.length?{...value,[path[0]]:replace(value[path[0]],path.slice(1),rows)}:rows;
const nodeOf=(row,delta)=>delta?row[1]:row;
export function checkpointWirePages(envelope){
 const path=graphSlot(envelope);if(!path)return null;
 const list=get(envelope,path),delta=path.at(-1)==='changed';
 if(!Array.isArray(list))throw Error('Invalid checkpoint graph list');
 // Even a small delta can contain a large document map or history array.
 if(list.length<=PAGE_ENTRIES&&list.every(r=>!Array.isArray(nodeOf(r,delta)?.payload)||nodeOf(r,delta).payload.length<=PAGE_ENTRIES)&&list.reduce((n,r)=>n+(nodeOf(r,delta)?.payload?.length||1),0)<=PAGE_ENTRIES)return null;
 const id=envelope.requestId;
 return (function*(){
  yield {wire:WIRE,id,phase:'begin',length:list.length,header:replace(envelope,path,[])};
  let rows=[],weight=0,offset=0;
  function* flush(){if(rows.length){yield {wire:WIRE,id,phase:'page',offset,rows};offset+=rows.length;rows=[];weight=0;}}
  for(const row of list){const node=nodeOf(row,delta),payload=node?.payload;
   if(Array.isArray(payload)&&payload.length>PAGE_ENTRIES){yield* flush();
    const header={...node,payload:[]};yield {wire:WIRE,id,phase:'part-start',offset,row:delta?[row[0],header]:header,length:payload.length};
    for(let at=0;at<payload.length;at+=PAGE_ENTRIES)yield {wire:WIRE,id,phase:'part',at,rows:payload.slice(at,at+PAGE_ENTRIES)};
    offset++;continue;
   }
   const cost=Array.isArray(payload)?payload.length+1:1;
   if(weight+cost>PAGE_ENTRIES)yield* flush();rows.push(row);weight+=cost;
  }
  yield* flush();yield {wire:WIRE,id,phase:'end'};
 })();
}
export class CheckpointWireReceiver{
 constructor(){this.pending=new Map();}
 clear(){this.pending.clear();}
 accept(message){
  if(message?.wire!==WIRE)return message;
  const {id,phase}=message,invalid=()=>{this.pending.delete(id);throw Error('Invalid checkpoint wire page');};
  if(phase==='batch'){
   const frames=message.frames;
   if(!this.pending.has(id)||!Array.isArray(frames)||frames.length<2||frames.length>32||frames.some(f=>f?.wire!==WIRE||f.id!==id||!['page','part','part-start'].includes(f.phase)))return invalid();
   for(const frame of frames)if(this.accept(frame)!==null)return invalid();
   return null;
  }
  if(phase==='begin'){
   const path=graphSlot(message.header);
   if(!path||message.header.requestId!==id||!Number.isSafeInteger(message.length)||message.length<0||this.pending.has(id)||get(message.header,path).length!==0)return invalid();
   this.pending.set(id,{header:message.header,path,length:message.length,rows:[],part:null});return null;
  }
  const p=this.pending.get(id);if(!p)return invalid();
  if(phase==='page'){
   if(p.part||message.offset!==p.rows.length||!Array.isArray(message.rows)||!message.rows.length||p.rows.length+message.rows.length>p.length)return invalid();
   for(const row of message.rows)p.rows.push(row);return null;
  }
  if(phase==='part-start'){
   const node=nodeOf(message.row,p.path.at(-1)==='changed');
   if(p.part||message.offset!==p.rows.length||p.rows.length>=p.length||!Number.isSafeInteger(message.length)||message.length<=PAGE_ENTRIES||!Array.isArray(node?.payload)||node.payload.length)return invalid();
   p.part={row:message.row,node,length:message.length};return null;
  }
  if(phase==='part'){
   const q=p.part;if(!q||message.at!==q.node.payload.length||!Array.isArray(message.rows)||!message.rows.length||q.node.payload.length+message.rows.length>q.length)return invalid();
   // Preserve sparse entries as sparse, not explicit undefined.
   const start=q.node.payload.length;q.node.payload.length+=message.rows.length;for(let i=0;i<message.rows.length;i++)if(Object.hasOwn(message.rows,i))q.node.payload[start+i]=message.rows[i];
   if(q.node.payload.length===q.length){p.rows.push(q.row);p.part=null;}return null;
  }
  if(phase!=='end'||p.part||p.rows.length!==p.length)return invalid();
  this.pending.delete(id);return replace(p.header,p.path,p.rows);
 }
}
/** Transfer only fresh source-packet copies; the caller's checkpoint remains usable. */
export function postCheckpointPage(post,frame){
 const source=frame.phase==='begin'?frame.header.payload?.checkpoint?.source:null;
 if(source?.bytes instanceof Uint8Array&&ArrayBuffer.isView(source.spans)){
  const bytes=source.bytes.slice(),spans=source.spans.slice();
  const header={...frame.header,payload:{...frame.header.payload,checkpoint:{...frame.header.payload.checkpoint,source:{...source,bytes,spans}}}};
  post({...frame,header},[bytes.buffer,spans.buffer]);
 }else post(frame,[]);
}

/** Bounded delivery batches preserve the individual ordered page protocol. Begin
 * and end remain independent, including the transferable source custody packet.
 * A batch cannot publish a graph or contain another request's pages. */
export function* checkpointDeliveryBatches(pages,limit=1){
 if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw Error('Invalid checkpoint page batch capacity');
 let frames=[];
 const flush=()=>{const rows=frames;frames=[];return rows.length===1?rows[0]:{wire:WIRE,id:rows[0].id,phase:'batch',frames:rows};};
 for(const frame of pages){
  if(frame.phase==='begin'||frame.phase==='end'){if(frames.length)yield flush();yield frame;continue;}
  if(frames.length&&frames[0].id!==frame.id)yield flush();frames.push(frame);if(frames.length===limit)yield flush();
 }
 if(frames.length)yield flush();
}
