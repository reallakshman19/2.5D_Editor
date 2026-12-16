import {drainCadSteps} from '../../core/cad-work-slices.js';
/** A delta is relative to one acknowledged native graph, never a command replay.
 * Positional graph slots may move on structural edits; those edits can send full state.
 * Exact comparison (including undefined, NaN, signed zero and binary views) avoids
 * JSON equality losing native values. All state is still reconstructed and checked.
 */
function same(a,b){
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||a.constructor!==b.constructor)return false;
 if(ArrayBuffer.isView(a)||a instanceof ArrayBuffer){const bytes=v=>v instanceof ArrayBuffer?new Uint8Array(v):new Uint8Array(v.buffer,v.byteOffset,v.byteLength),x=bytes(a),y=bytes(b);return x.length===y.length&&x.every((v,i)=>v===y[i]);}
 // Graph transport arrays have indexed payloads. Fast-path their common dense
 // representation, retaining exact value comparison and sparse-slot identity.
 if(Array.isArray(a)){if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(Object.hasOwn(a,i)!==Object.hasOwn(b,i)||!same(a[i],b[i]))return false;return true;}
 const ka=Object.keys(a),kb=Object.keys(b);if(ka.length!==kb.length)return false;for(let i=0;i<ka.length;i++){const k=ka[i];if(k!==kb[i]||!same(a[k],b[k]))return false;}return true;
}
const identity=p=>p&&({documentId:p.documentId,revision:p.revision,contentStateId:p.contentStateId});
export const checkpointIdentity=identity;
export function checkpointUpdate(prior,next,expected){
 if(!prior||!same(identity(prior),expected)||prior.documentId!==next.documentId||prior.schema!==next.schema||prior.tokenCount!==next.tokenCount||prior.byteLength!==next.byteLength)return {kind:'full',packet:next};
 const changed=[];for(let i=0;i<next.nodes.length;i++)if(!same(prior.nodes[i],next.nodes[i]))changed.push([i,next.nodes[i]]);
 if(changed.length>=next.nodes.length)return {kind:'full',packet:next};
 const {nodes,...header}=next;return {kind:'delta',base:identity(prior),header,length:nodes.length,changed};
}
export function applyCheckpointUpdate(prior,update){return drainCadSteps(applyCheckpointUpdateSteps(prior,update));}
export function* applyCheckpointUpdateSteps(prior,update){
 if(update?.kind==='full')return update.packet;
 if(update?.kind!=='delta'||!prior||!same(identity(prior),update.base)||update.header?.documentId!==prior.documentId||update.header?.schema!==prior.schema||!Number.isSafeInteger(update.length)||update.length<0||!Array.isArray(update.changed))throw Error('Invalid or stale native checkpoint delta');
 const nodes=prior.nodes.slice(0,update.length);nodes.length=update.length;const seen=new Set();
 let work=0;for(const [i,node] of update.changed){if((work++&255)===0)yield {phase:'Adopting checkpoint delta',completed:work,total:update.changed.length};if(!Number.isSafeInteger(i)||i<0||i>=nodes.length||seen.has(i)||!node)throw Error('Invalid native checkpoint slot');seen.add(i);nodes[i]=node;}
 for(let i=0;i<nodes.length;i++){if((i&1023)===0)yield {phase:'Checking checkpoint slots',completed:i,total:nodes.length};if(!nodes[i])throw Error('Missing native checkpoint slot');}
 return {...update.header,nodes};
}
