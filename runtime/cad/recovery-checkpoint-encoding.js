// Compact records are an internal worker encoding, not a new durable format.
// Keep the v1 recovery journal readable by the previous editor. Re-encode only
// the record payloads; preserve graph slots, aliases, tokens and binary bytes.
export function* legacyRecoveryCheckpointSteps(packet,{consume=false}={}){
 if(!packet||!Array.isArray(packet.nodes))throw Error('Invalid native recovery checkpoint');
 let nodes=null,work=0;
 for(let i=0;i<packet.nodes.length;i++){
  if((work++&255)===0)yield {phase:'Encoding durable native recovery',completed:i,total:packet.nodes.length};
  const n=packet.nodes[i];
  if(n.kind==='token-list'){
   if(!(n.payload instanceof Uint32Array))throw Error('Invalid native token list');
   const payload=[];for(const offset of n.payload){if((work++&255)===0)yield {phase:'Encoding durable native recovery',completed:i,total:packet.nodes.length};payload.push(['token',offset]);}
   nodes??=consume?packet.nodes:packet.nodes.slice();nodes[i]={...n,kind:'array',payload};continue;
  }
  if(n.kind!=='record'&&n.kind!=='null-record'&&n.compact!==true)continue;
  if(!Array.isArray(n.payload)||n.payload.length%2)throw Error('Invalid compact recovery record');
  const payload=[];
  for(let j=0;j<n.payload.length;j+=2){
   if((work++&255)===0)yield {phase:'Encoding durable native recovery',completed:i,total:packet.nodes.length};
   const k=n.payload[j];if(typeof k!=='string')throw Error('Invalid compact recovery key');
   payload.push([k,n.payload[j+1]]);
  }
  // Allocation is delayed until a compact record actually needs conversion.
  nodes??=consume?packet.nodes:packet.nodes.slice();const {compact,...header}=n;nodes[i]={...header,kind:n.kind==='record'?'object':n.kind==='null-record'?'null':n.kind,payload};
 }
 return nodes&&!consume?{...packet,nodes}:packet;
}
