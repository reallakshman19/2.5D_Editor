import {canonicalHandle,inventoryIndex} from './identity.js';
const handle=v=>v==null?null:canonicalHandle(v)==='0'?null:canonicalHandle(v);
const scalarEqual=(a,b)=>typeof a==='number'&&typeof b==='number'?Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8:a===b;
function equal(a,b){
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
  if(a&&b&&typeof a==='object'&&typeof b==='object')return Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>Object.hasOwn(b,k)&&equal(v,b[k]));
  return scalarEqual(a,b);
}
export function observeNativePayload(source,receiver,key){
  if(!receiver)return 'missing';
  if(key==='modelerPayload'){
    if(!source.modelerPayloadComplete||!receiver.modelerPayloadComplete||!Array.isArray(source[key])||!Array.isArray(receiver[key]))return 'unverified';
  }else{
    const bits=key+'Bits';
    const complete=graph=>Number.isSafeInteger(graph[bits])&&graph[bits]>=0&&typeof graph[key]==='string'&&graph[key].length===Math.ceil(graph[bits]/8)*2;
    if(!complete(source)||!complete(receiver))return 'unverified';
    if(source[bits]!==receiver[bits])return 'changed';
  }
  return equal(source[key],receiver[key])?'matched':'changed';
}
const references=new Set(['owner','layer','linetype','material','plotStyle','shadow','fullVisualStyle','faceVisualStyle','edgeVisualStyle','extensionDictionary','reactors','dictionaryChildren','dictionaryDefault','ownedEntities','inserts','viewports','xrecordRefs','typedRefs','compoundChildren','modelerHistory','underlayDefinition']);
const helixFields=['axis_base_pt','start_pt','axis_vector','radius','turns','turn_height'];
const hasHelixGeometry=graph=>helixFields.every(key=>{
  const value=graph.fields?.[key];
  return Array.isArray(value)?value.length===3&&value.every(Number.isFinite):Number.isFinite(value);
});
function refMap(value,fn){
  if(Array.isArray(value))return value.map(x=>refMap(x,fn));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,refMap(v,fn)]));
  return fn(value);
}
export function compareNativeGraph(before,after,{mapping=null,patches=[]}={}){
  const a=inventoryIndex(before),b=inventoryIndex(after),issues=[],families=new Map(),forward=new Map(),reverse=new Map();
  const add=(code,obj,message,outcome='unknown')=>issues.push({code,stage:'native-graph-audit',handleHex:obj?.handleHex??null,entityType:obj?.type??null,message,outcome});
  const family=type=>{if(!families.has(type))families.set(type,{type,expected:0,matched:0,missing:0,changed:0,unverified:0});return families.get(type);};
  const modelerPayloads={expected:0,matched:0,changed:0,missing:0,unverified:0};
  const opaquePayloads={expected:0,byteMatched:0,changed:0,missing:0,unverified:0,referenceStatus:'unverified'};
  const supplied=mapping??[...a.out.keys()].map(h=>[h,h]);
  const sourceUses=new Map(),receiverUses=new Map();
  for(const row of supplied){const h=handle(row?.[0]),k=handle(row?.[1]);if(h&&k){sourceUses.set(h,(sourceUses.get(h)??0)+1);receiverUses.set(k,(receiverUses.get(k)??0)+1);}}
  for(const row of supplied){
    const h=handle(row?.[0]),k=handle(row?.[1]);if(!h||!k||!a.out.has(h)||!b.out.has(k)||a.out.get(h).type!==b.out.get(k).type){add('NATIVE_MAPPING_UNRESOLVED',a.out.get(h),'Source or receiver handle/type not independently resolved');continue;}
    if(sourceUses.get(h)!==1||receiverUses.get(k)!==1){add('NATIVE_MAPPING_AMBIGUOUS',a.out.get(h),'Mapping is not one-to-one','changed');continue;}
    forward.set(h,k);reverse.set(k,h);
  }
  for(const h of [...a.ambiguous,...b.ambiguous])add('NATIVE_DUPLICATE_HANDLE',{handleHex:h},'Duplicate handle in source or receiver inventory','changed');
  if(before.units!==after.units)add('NATIVE_UNIT_DRIFT',null,'Native drawing units differ','changed');
  const mapped=v=>{const h=handle(v);return h==null?null:forward.get(h)??`UNRESOLVED:${h}`;};
  const observed=v=>handle(v);
  const fields=['start','end','center','radius','angles','normal','point','insertion','scale','rotation','color'];
  const patchFields=new Set(patches.map(p=>handle(p.ref.handleHex)+':'+p.field));
  for(const [h,obj] of a.out){
    const f=family(obj.type);f.expected++;
    const other=b.out.get(forward.get(h));
    if(obj.graph&&Object.hasOwn(obj.graph,'modelerPayload')){
      modelerPayloads.expected++;
      if(!other)modelerPayloads.missing++;
      else if(!other.graph)modelerPayloads.unverified++;
      else modelerPayloads[observeNativePayload(obj.graph,other.graph,'modelerPayload')]++;
    }
    for(const key of ['opaque','opaqueRest'])if(obj.graph?.[key+'Bits']>0){
      opaquePayloads.expected++;
      const result=!other?'missing':!other.graph?'unverified':observeNativePayload(obj.graph,other.graph,key);
      opaquePayloads[result==='matched'?'byteMatched':result]++;
    }
    if(!other){f.missing++;add('NATIVE_OBJECT_UNMAPPED',obj,'No unique receiver record of matching family','omitted');continue;}
    if(!obj.graph||!other.graph){f.unverified++;add('NATIVE_FIELDS_UNAVAILABLE',obj,'Native graph observations missing');continue;}
    // Matching opaque bytes cannot resolve embedded references.
    let changed=false,unverified=obj.graph.opaqueBits>0||obj.graph.opaqueRestBits>0;
    if(obj.type==='HELIX'&&(!hasHelixGeometry(obj.graph)||!hasHelixGeometry(other.graph))){
      unverified=true;
      add('NATIVE_HELIX_GEOMETRY_UNVERIFIED',obj,'The decoder did not expose complete HELIX axis and turn geometry');
    }
    for(const key of fields)if(Object.hasOwn(obj,key)&&!patchFields.has(h+':'+key)){
      if(!equal(obj[key],other[key])){changed=true;add('NATIVE_GEOMETRY_FIELD_DRIFT',obj,key+' differs from source native value','changed');}
    }
    for(const [key,v] of Object.entries(obj.graph)){
      if(key==='schema'||key==='metadataFieldCount')continue;
      const received=other.graph[key];
      if(key==='modelerPayload'&&!obj.graph.modelerPayloadComplete||key==='compoundChildren'&&v===null||key==='underlayClip'&&v===null||key==='opaque'&&obj.graph.opaqueBits>0&&v===null||key==='opaqueRest'&&obj.graph.opaqueRestBits>0&&v===null||key==='eed'&&Array.isArray(v)&&v.some(x=>x.size>0&&x.raw===null)||key==='dictionaryKeys'&&(v===null||v.some(x=>x===null))||key==='xrecordPayload'&&(v===null||!obj.graph.xrecordPayloadComplete||v.some(x=>x.value?.bytes===null))){
        unverified=true;add('NATIVE_OPAQUE_UNVERIFIED',obj,key+' populated but bytes unavailable');continue;
      }
      const expected=references.has(key)?refMap(v,mapped):key==='xrecordPayload'&&Array.isArray(v)?v.map(x=>Object.hasOwn(x,'reference')?{...x,reference:mapped(x.reference)}:x):v;
      const actual=references.has(key)?refMap(received,observed):key==='xrecordPayload'&&Array.isArray(received)?received.map(x=>Object.hasOwn(x,'reference')?{...x,reference:observed(x.reference)}:x):received;
      if(!equal(expected,actual)){changed=true;add('NATIVE_GRAPH_FIELD_DRIFT',obj,key+' differs under declared mapping','changed');}
    }
    if(changed)f.changed++;else if(unverified)f.unverified++;else f.matched++;
  }
  let verifiedPatches=0;
  for(const p of patches){
    const h=handle(p.ref.handleHex),obj=a.out.get(h),out=b.out.get(forward.get(h)),v=out?.[p.field];
    const actual=Array.isArray(v)?v:[v];
    const expected=p.after;
    const matches=actual.length===expected.length&&expected.every((x,i)=>p.field==='angles'&&Number.isFinite(actual[i])?scalarEqual(Math.atan2(Math.sin(x-actual[i]),Math.cos(x-actual[i])),0):scalarEqual(x,actual[i]));
    const owner=handle(p.ref.ownerHex),sourceOwner=handle(obj?.ownerHex),actualOwner=handle(out?.ownerHex);
    const expectedOwner=owner==null?null:forward.get(owner);
    const layer=handle(obj?.layerHex),expectedLayer=layer==null?null:forward.get(layer);
    const ownership=!!obj?.entity&&!!out?.entity&&!!obj.graph&&!!out.graph&&owner===sourceOwner&&expectedOwner===actualOwner&&p.ref.space===obj.space&&obj.space===out.space&&p.entityType===obj.type;
    const layerMatches=expectedLayer===handle(out?.layerHex);
    if(!ownership||!layerMatches||!matches){
      const reason=!ownership?'entity identity, owner or space could not be verified':!layerMatches?'layer could not be verified':'reopened value differs from the requested edit';
      issues.push({code:'NATIVE_EDIT_NOT_RETAINED',stage:'edit-verification',handleHex:h,entityType:p.entityType,field:p.field,message:reason,outcome:ownership&&layerMatches?'changed':'unknown'});
    }else verifiedPatches++;
  }
  const receiverUnmapped=[...b.out.keys()].filter(h=>!reverse.has(h)).length;
  if(receiverUnmapped)add('NATIVE_RECEIVER_UNMAPPED',null,receiverUnmapped+' receiver records lack verified source correspondence');
  add('NATIVE_GRAPH_SCOPE',null,'Typed scalar/reference observations and bounded opaque bytes only; unrepresented fields, full binary framing and semantic closure remain unverified');
  return {issues,summary:{status:'BOUNDED_NATIVE_OBSERVATIONS',source:a.out.size,receiver:b.out.size,mapped:forward.size,receiverUnmapped,expectedPatches:patches.length,verifiedPatches,modelerPayloads,opaquePayloads,families:[...families.values()]}};
}

export function nativePatchVerification(patches,graph,reader){
  const verified=graph?.summary.verifiedPatches??0;
  const first=patches[0];
  const failure=graph?.issues.find(issue=>issue.code==='NATIVE_EDIT_NOT_RETAINED');
  return {
    status:!graph?'unavailable':verified!==patches.length?'failed':patches.length?'verified':'no-edits',
    expected:patches.length,verified,reader,decoder:'LibreDWG',
    firstFailure:failure??(!graph&&first?{
      handleHex:first.ref.handleHex,entityType:first.entityType,field:first.field,
      message:'native readback was unavailable',
    }:null),
  };
}
