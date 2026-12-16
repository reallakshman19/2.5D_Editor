import {GripEditCommand as PointerGripEditCommand} from '../../core/grips/grip-edit-command.js';
import {DxfDocument} from '../../formats/dxf/model/dxf-document.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {DxfBlock} from '../../formats/dxf/model/dxf-block.js';
import {DxfLayer} from '../../formats/dxf/model/dxf-layer.js';
import {DxfTable,DxfTableRecord} from '../../formats/dxf/model/dxf-table.js';
import {DxfHandleRegistry} from '../../formats/dxf/model/dxf-handle-registry.js';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
import {nativeTokenOffsets} from './native-token-list.js';
import {drainCadSteps} from '../../core/cad-work-slices.js';
import * as C from '../../core/commands/cad/index.js';
const schema='native-authority-checkpoint/v1',tokenMaps=new WeakMap();
const classes=new Map([DxfDocument,DxfEntity,DxfBlock,DxfLayer,DxfTable,DxfTableRecord,DxfHandleRegistry,C.ChangeSet,C.CadCommand,...Object.values(C).filter(x=>typeof x==='function'&&x.prototype instanceof C.CadCommand)].map(x=>[x.name,x.prototype]));
classes.set('PointerGripEditCommand',PointerGripEditCommand.prototype);
const names=new Map([...classes].map(([name,p])=>[p,name]));
const unsupported=message=>Object.assign(Error(message),{code:'CAD_CHECKPOINT_UNSUPPORTED'});
/** Lossless graph transport, not JSON serialization or command replay. Token
 * references are source offsets; shared entity aliases and history images stay shared.
 * Executable closures and unrecognized prototypes never cross the boundary.
 * Plain records use alternating key/value slots rather than nested pair arrays;
 * older object/null records remain readable for persisted recovery. */
export function captureNativeCheckpoint(authority,options={}){return drainCadSteps(captureNativeCheckpointSteps(authority,options));}
export function* captureNativeCheckpointSteps(authority,{includeSource=true}={}){
 const doc=authority.document,history=authority.commandHistory,stream=doc?.tokenStream;
 if(!stream||history._batch)throw unsupported('Native source or open history batch cannot be transferred');
 const nodes=[],seen=new Map(),stack=[];let visited=0;
 // Iterative depth-first traversal retains the previous graph slot ordering without
 // allocating a generator for every primitive value or recursing into native history.
 function encode(value){
  if(typeof value==='function'||typeof value==='symbol')throw unsupported('Native checkpoint contains nontransferable command closure');
  if(value===null||typeof value!=='object')return value;
  if(value===stream)return ['stream'];if(value===stream.tokens)return ['tokens'];if(value===stream.diagnostics)return ['diagnostics'];
  if(value.stream===stream&&Object.isFrozen(value)&&Number.isSafeInteger(value.start))return ['token',value.start];
  if(seen.has(value))return ['ref',seen.get(value)];
  const index=nodes.length;seen.set(value,index);nodes.push(null);
  let kind,payload=[],iterator;
  if(Array.isArray(value)){const offsets=nativeTokenOffsets(value,stream);if(offsets){kind='token-list';payload=offsets;}else{kind='array';iterator=value.values();}}
  else if(value instanceof Map){kind='map';iterator=value.entries();}
  else if(value instanceof Set){kind='set';iterator=value.values();}
  else if(ArrayBuffer.isView(value)||value instanceof ArrayBuffer){kind='buffer';payload=structuredClone(value);}
  else{const p=Object.getPrototypeOf(value);kind=p===Object.prototype?'record':p===null?'null-record':names.get(p);if(!kind)throw unsupported('Nontransferable native prototype '+(p?.constructor?.name||'unknown'));iterator=Object.keys(value).values();}
  nodes[index]={kind,payload,frozen:Object.isFrozen(value),...(iterator&&!Array.isArray(value)&&!(value instanceof Map)&&!(value instanceof Set)&&kind!=='record'&&kind!=='null-record'?{compact:true}:{})};
  if(iterator)stack.push({kind,value,payload,iterator,pending:null});return ['ref',index];
 }
 const historyState={maxHistory:history.maxHistory,undoStack:history.undoStack,redoStack:history.redoStack,document:history._document,ledger:history._ledger,serial:history._serial,states:[...history.undoStack,...history.redoStack].map(c=>[c,history._states.get(c)])};
 const root=encode({document:doc,history:historyState,transactions:authority.committedTransactions});
 while(stack.length){
  if((visited++&255)===0)yield {phase:'Capturing native checkpoint',completed:visited};
  const frame=stack.at(-1);
  if(frame.pending){const pending=frame.pending;frame.pending=null;pending.row.push(encode(pending.value));continue;}
  const step=frame.iterator.next();if(step.done){stack.pop();continue;}
  const v=step.value;
  if(frame.kind==='array'||frame.kind==='set'){frame.payload.push(encode(v));continue;}
  if(frame.kind==='map'){const row=[encode(v[0])];frame.payload.push(row);frame.pending={row,value:v[1]};continue;}
  const d=Object.getOwnPropertyDescriptor(frame.value,v);if(!d||!('value' in d))throw unsupported('Nontransferable native accessor '+v);const encoded=encode(d.value);frame.payload.push(v,encoded);
 }

 return {schema,documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId,tokenCount:stream.tokens.length,byteLength:stream.byteLength,diagnostics:structuredClone(stream.diagnostics),root,nodes,...(includeSource?{source:yield* stream.preparedPacketSteps()}:{})};
}
export function restoreNativeCheckpoint(packet,options={}){return drainCadSteps(restoreNativeCheckpointSteps(packet,options));}
export function* restoreNativeCheckpointSteps(packet,{stream=null}={}){
 if(packet?.schema!==schema||!Array.isArray(packet.nodes))throw Error('Invalid native checkpoint');
 if(!stream){const source=packet.source;if(!source)throw Error('Checkpoint source custody missing');const input=source.metadata.inputKind==='text'?new TextDecoder('utf-8',{ignoreBOM:true}).decode(source.bytes):source.bytes;stream=yield* DxfTokenStream.restorePreparedSteps(input,source);}
 if(stream.tokens.length!==packet.tokenCount||stream.byteLength!==packet.byteLength)throw Error('Checkpoint source custody differs');
 if(JSON.stringify(stream.diagnostics)!==JSON.stringify(packet.diagnostics))throw unsupported('Source diagnostics changed during worker preparation');
 let tokenMap=tokenMaps.get(stream);if(!tokenMap){tokenMap=new Map();let i=0;for(const t of stream.tokens){if((i++&1023)===0)yield {phase:'Indexing checkpoint tokens',completed:i,total:stream.tokens.length};tokenMap.set(t.start,t);}tokenMaps.set(stream,tokenMap); }
 const values=[];let slot=0;
 function allocate(n){switch(n.kind){case 'token-list':case 'array':return [];case 'map':return new Map();case 'set':return new Set();case 'buffer':return structuredClone(n.payload);case 'record':case 'object':return {};case 'null-record':case 'null':return Object.create(null);default:if(!classes.has(n.kind))throw Error('Unknown native checkpoint type '+n.kind);return Object.create(classes.get(n.kind));}}
 for(const n of packet.nodes){if((slot++&255)===0)yield {phase:'Allocating checkpoint graph',completed:slot,total:packet.nodes.length};values.push(allocate(n));}
 function decode(v){if(!Array.isArray(v))return v;switch(v[0]){case 'stream':return stream;case 'tokens':return stream.tokens;case 'diagnostics':return stream.diagnostics;case 'token':if(!tokenMap.has(v[1]))throw Error('Missing native token offset');return tokenMap.get(v[1]);case 'ref':if(!Number.isSafeInteger(v[1])||v[1]<0||v[1]>=values.length)throw Error('Invalid checkpoint reference');return values[v[1]];default:throw Error('Invalid checkpoint value');}}
 let work=0;
 for(let i=0;i<packet.nodes.length;i++){const n=packet.nodes[i],value=values[i];if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};switch(n.kind){case 'token-list':{if(!(n.payload instanceof Uint32Array))throw Error('Invalid native token list');for(const offset of n.payload){if((work++&255)===0)yield {phase:'Linking native token list',completed:i,total:packet.nodes.length};const token=tokenMap.get(offset);if(!token)throw Error('Missing native token offset');value.push(token);}break;}case 'array':for(const v of n.payload){if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};value.push(decode(v));}break;case 'map':for(const [k,v] of n.payload){if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};value.set(decode(k),decode(v));}break;case 'set':for(const v of n.payload){if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};value.add(decode(v));}break;case 'buffer':break;case 'record':case 'null-record':{if(!Array.isArray(n.payload)||n.payload.length%2)throw Error('Invalid compact checkpoint record');for(let j=0;j<n.payload.length;j+=2){if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};const k=n.payload[j];if(typeof k!=='string')throw Error('Invalid compact checkpoint key');const decoded=decode(n.payload[j+1]);if(n.kind==='null-record'||!(k in Object.prototype))value[k]=decoded;else Object.defineProperty(value,k,{value:decoded,enumerable:true,writable:true,configurable:true});}break;}default:{const write=(k,v)=>{if(typeof k!=='string')throw Error('Invalid native checkpoint key');const decoded=decode(v);if(n.kind==='null'||n.kind==='object'&&!(k in Object.prototype))value[k]=decoded;else Object.defineProperty(value,k,{value:decoded,enumerable:true,writable:true,configurable:true});};if(n.compact===true){if(!Array.isArray(n.payload)||n.payload.length%2)throw Error('Invalid compact class checkpoint');for(let j=0;j<n.payload.length;j+=2){if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};write(n.payload[j],n.payload[j+1]);}}else for(const [k,v] of n.payload){if((work++&255)===0)yield {phase:'Linking checkpoint graph',completed:i,total:packet.nodes.length};write(k,v);} }}}
 for(let i=0;i<packet.nodes.length;i++){if((i&255)===0)yield {phase:'Finalizing checkpoint graph',completed:i,total:packet.nodes.length};if(packet.nodes[i].frozen&&!ArrayBuffer.isView(values[i]))Object.freeze(values[i]);}

 const {document,history:h,transactions}=decode(packet.root);
 if(!(document instanceof DxfDocument)||document.id!==packet.documentId||document.revision!==packet.revision||document.contentStateId!==packet.contentStateId||document.tokenStream!==stream||document.entityIndex!==document.entitiesById||!(transactions instanceof Map))throw Error('Native checkpoint identity mismatch');
 const history=new C.CommandHistory({maxHistory:h.maxHistory});history.undoStack=h.undoStack;history.redoStack=h.redoStack;history._document=h.document;history._ledger=h.ledger;history._serial=h.serial;history._states=new WeakMap(h.states);
 if(history._document&&history._document!==document||h.states.some(([c,s])=>!(c instanceof C.CadCommand)||!s))throw Error('Native checkpoint history mismatch');
 return {document,history,transactions};
}
