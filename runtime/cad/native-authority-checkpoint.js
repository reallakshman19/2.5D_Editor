import {GripEditCommand as PointerGripEditCommand} from '../../core/grips/grip-edit-command.js';
import {DxfDocument} from '../../formats/dxf/model/dxf-document.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {DxfBlock} from '../../formats/dxf/model/dxf-block.js';
import {DxfLayer} from '../../formats/dxf/model/dxf-layer.js';
import {DxfTable,DxfTableRecord} from '../../formats/dxf/model/dxf-table.js';
import {DxfHandleRegistry} from '../../formats/dxf/model/dxf-handle-registry.js';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
import {drainCadSteps} from '../../core/cad-work-slices.js';
import * as C from '../../core/commands/cad/index.js';
const schema='native-authority-checkpoint/v1',tokenMaps=new WeakMap();
const classes=new Map([DxfDocument,DxfEntity,DxfBlock,DxfLayer,DxfTable,DxfTableRecord,DxfHandleRegistry,C.ChangeSet,C.CadCommand,...Object.values(C).filter(x=>typeof x==='function'&&x.prototype instanceof C.CadCommand)].map(x=>[x.name,x.prototype]));
classes.set('PointerGripEditCommand',PointerGripEditCommand.prototype);
const names=new Map([...classes].map(([name,p])=>[p,name]));
const unsupported=message=>Object.assign(Error(message),{code:'CAD_CHECKPOINT_UNSUPPORTED'});
/** Lossless graph transport, not JSON serialization or command replay. Token
 * references are source offsets; shared entity aliases and history images stay shared.
 * Executable closures and unrecognized prototypes never cross the boundary. */
export function captureNativeCheckpoint(authority,{includeSource=true}={}){
 const doc=authority.document,history=authority.commandHistory,stream=doc?.tokenStream;
 if(!stream||history._batch)throw unsupported('Native source or open history batch cannot be transferred');
 const nodes=[],seen=new Map();
 function encode(value){
  if(typeof value==='function'||typeof value==='symbol')throw unsupported('Native checkpoint contains nontransferable command closure');
  if(value===null||typeof value!=='object')return value;
  if(value===stream)return ['stream'];if(value===stream.tokens)return ['tokens'];if(value===stream.diagnostics)return ['diagnostics'];
  if(value.stream===stream&&Object.isFrozen(value)&&Number.isSafeInteger(value.start))return ['token',value.start];
  if(seen.has(value))return ['ref',seen.get(value)];
  const index=nodes.length;seen.set(value,index);nodes.push(null);
  let kind,payload;
  if(Array.isArray(value)){kind='array';payload=value.map(encode);}
  else if(value instanceof Map){kind='map';payload=[...value].map(([k,v])=>[encode(k),encode(v)]);}
  else if(value instanceof Set){kind='set';payload=[...value].map(encode);}
  else if(ArrayBuffer.isView(value)||value instanceof ArrayBuffer){kind='buffer';payload=structuredClone(value);}
  else{const p=Object.getPrototypeOf(value);kind=p===Object.prototype?'object':p===null?'null':names.get(p);if(!kind)throw unsupported('Nontransferable native prototype '+(p?.constructor?.name||'unknown'));
   payload=Object.keys(value).map(k=>{const d=Object.getOwnPropertyDescriptor(value,k);if(!('value' in d))throw unsupported('Nontransferable native accessor '+k);return [k,encode(d.value)];});}
  nodes[index]={kind,payload,frozen:Object.isFrozen(value)};return ['ref',index];
 }
 const historyState={maxHistory:history.maxHistory,undoStack:history.undoStack,redoStack:history.redoStack,document:history._document,ledger:history._ledger,serial:history._serial,states:[...history.undoStack,...history.redoStack].map(c=>[c,history._states.get(c)])};
 const root=encode({document:doc,history:historyState,transactions:authority.committedTransactions});
 return {schema,documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId,tokenCount:stream.tokens.length,byteLength:stream.byteLength,diagnostics:structuredClone(stream.diagnostics),root,nodes,...(includeSource?{source:stream.preparedPacket()}:{})};
}
export function restoreNativeCheckpoint(packet,{stream=null}={}){
 if(packet?.schema!==schema||!Array.isArray(packet.nodes))throw Error('Invalid native checkpoint');
 if(!stream){const source=packet.source;if(!source)throw Error('Checkpoint source custody missing');const input=source.metadata.inputKind==='text'?new TextDecoder('utf-8',{ignoreBOM:true}).decode(source.bytes):source.bytes;stream=drainCadSteps(DxfTokenStream.restorePreparedSteps(input,source));}
 if(stream.tokens.length!==packet.tokenCount||stream.byteLength!==packet.byteLength)throw Error('Checkpoint source custody differs');
 if(JSON.stringify(stream.diagnostics)!==JSON.stringify(packet.diagnostics))throw unsupported('Source diagnostics changed during worker preparation');
 let tokenMap=tokenMaps.get(stream);if(!tokenMap){tokenMap=new Map(stream.tokens.map(t=>[t.start,t]));tokenMaps.set(stream,tokenMap);}
 const values=packet.nodes.map(n=>{switch(n.kind){case 'array':return [];case 'map':return new Map();case 'set':return new Set();case 'buffer':return structuredClone(n.payload);case 'object':return {};case 'null':return Object.create(null);default:if(!classes.has(n.kind))throw Error('Unknown native checkpoint type '+n.kind);return Object.create(classes.get(n.kind));}});
 function decode(v){if(!Array.isArray(v))return v;switch(v[0]){case 'stream':return stream;case 'tokens':return stream.tokens;case 'diagnostics':return stream.diagnostics;case 'token':if(!tokenMap.has(v[1]))throw Error('Missing native token offset');return tokenMap.get(v[1]);case 'ref':if(!Number.isSafeInteger(v[1])||v[1]<0||v[1]>=values.length)throw Error('Invalid checkpoint reference');return values[v[1]];default:throw Error('Invalid checkpoint value');}}
 packet.nodes.forEach((n,i)=>{const value=values[i];switch(n.kind){case 'array':for(const v of n.payload)value.push(decode(v));break;case 'map':for(const [k,v] of n.payload)value.set(decode(k),decode(v));break;case 'set':for(const v of n.payload)value.add(decode(v));break;case 'buffer':break;default:for(const [k,v] of n.payload)Object.defineProperty(value,k,{value:decode(v),enumerable:true,writable:true,configurable:true});}});
 packet.nodes.forEach((n,i)=>{if(n.frozen&&!ArrayBuffer.isView(values[i]))Object.freeze(values[i]);});
 const {document,history:h,transactions}=decode(packet.root);
 if(!(document instanceof DxfDocument)||document.id!==packet.documentId||document.revision!==packet.revision||document.contentStateId!==packet.contentStateId||document.tokenStream!==stream||document.entityIndex!==document.entitiesById||!(transactions instanceof Map))throw Error('Native checkpoint identity mismatch');
 const history=new C.CommandHistory({maxHistory:h.maxHistory});history.undoStack=h.undoStack;history.redoStack=h.redoStack;history._document=h.document;history._ledger=h.ledger;history._serial=h.serial;history._states=new WeakMap(h.states);
 if(history._document&&history._document!==document||h.states.some(([c,s])=>!(c instanceof C.CadCommand)||!s))throw Error('Native checkpoint history mismatch');
 return {document,history,transactions};
}
