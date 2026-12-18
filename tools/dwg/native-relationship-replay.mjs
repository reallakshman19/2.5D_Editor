// Re-open actual independent native source and receiver inventories.
// Comparison is source-identity based; missing mappings never pass.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {devNull} from 'node:os';
import {args,getCorpus,digest} from './inventory.mjs';
import {observeNativePayload} from '../../formats/dwg/native-graph-audit.js';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out),results=[];
await mkdir(out,{recursive:true});
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
for(const row of rows){
 const r={id:row.id,sourceSHA:row.sha256,version:row.version,relations:[],layerLinetype:[],ownedBlockLayout:[],opaque:[],modeler:[]};
 try{
  const dir=resolve(o.matrix),source=resolve(root,row.path),aFile=resolve(out,row.id+'.source.json');
  execFileSync(o.reader,['dwg',source,aFile,devNull],{stdio:'ignore',timeout:120000});
  const a=JSON.parse(await readFile(aFile)),b=JSON.parse(await readFile(resolve(dir,row.id+'.dwg.inventory.json'))),receipt=JSON.parse(await readFile(resolve(dir,row.id+'.receipt.json')));
  r.outputSHA=digest(await readFile(resolve(dir,row.id+'.dwg')));
  const counts=new Map(),bi=new Map();for(const x of b.objects){counts.set(x.handleHex,(counts.get(x.handleHex)||0)+1);bi.set(x.handleHex,x);}
  const map=new Map(receipt.writerReceipt?.mapping??(receipt.codec==='libredwg-native-recovery'?a.objects.map(x=>[x.handleHex,x.handleHex]):[]));
  const remap=h=>h==null?null:map.get(h)??'UNMAPPED:'+h;
  const refs=l=>Array.isArray(l)?l.map(remap):l;
  const unique=h=>{const k=map.get(h);return counts.get(k)===1?bi.get(k):null;};
  for(const x of a.objects){
   const g=x.graph;if(!g)continue;
   const y=unique(x.handleHex),z=y?.type===x.type?y.graph:null,head={handle:x.handleHex,mapped:y?.handleHex??null,type:x.type};
   for(const [kind,sourceRef,observed] of [
    ['EXTENSION_DICTIONARY',g.extensionDictionary,z?.extensionDictionary],
    ['LEADER_ANNOTATION',x.type==='LEADER'?g.typedRefs?.associated_annotation:null,z?.typedRefs?.associated_annotation],
   ])if(sourceRef&&sourceRef!=='0'){
    const expected=unique(sourceRef)?.handleHex??null;
    r.relations.push({...head,kind,sourceRef,expected,observed:observed??null,
      status:expected&&observed===expected?'EQUAL':'DIFFERENT_OR_UNVERIFIED'});
   }
   if(g.dictionaryKeys){
    const expected=g.dictionaryKeys.map((key,i)=>[key,remap(g.dictionaryChildren?.[i])]);
    const observed=z?.dictionaryKeys?.map((key,i)=>[key,z.dictionaryChildren?.[i]])??null;
    // Compare entries separately; dictionary ordering is not ownership.
    for(let i=0;i<expected.length;i++){const [key,child]=expected[i],matches=observed?.filter(v=>eq(v[0],key))||[];
      r.relations.push({...head,kind:'DICTIONARY_ENTRY',key,sourceChild:g.dictionaryChildren?.[i],expected:child,observed:matches[0]?.[1]??null,status:child!=null&&!String(child).startsWith('UNMAPPED:')&&matches.length===1&&matches[0][1]===child?'EQUAL':'DIFFERENT_OR_UNVERIFIED'});}
   }
   if(Object.hasOwn(g,'xrecordPayload')){
    const expected=g.xrecordPayload?.map(v=>Object.hasOwn(v,'reference')?{...v,reference:remap(v.reference)}:v)??null,observed=z?.xrecordPayload??null;
    r.relations.push({...head,kind:'XRECORD_PAYLOAD',expectedCount:expected?.length,observedCount:observed?.length,status:g.xrecordPayloadComplete&&z?.xrecordPayloadComplete&&expected!==null&&eq(expected,observed)?'EQUAL':'DIFFERENT_OR_UNVERIFIED'});
   }
   if(x.entity&&z){
    const expectedLayer=remap(g.layer),expectedMode=g.linetypeMode,expectedRef=remap(g.linetype);
    r.layerLinetype.push({...head,expectedLayer,observedLayer:z.layer,expectedMode,observedMode:z.linetypeMode,expectedRef,observedRef:z.linetype,status:expectedLayer===z.layer&&expectedMode===z.linetypeMode&&(expectedMode!==3||expectedRef===z.linetype)?'EQUAL':'DIFFERENT_OR_UNVERIFIED'});
   }
   for(const key of ['ownedEntities','compoundChildren','viewports'])if(Array.isArray(g[key])&&g[key].length){
    const expected=refs(g[key]),observed=z?.[key]??null;r.ownedBlockLayout.push({...head,key,expectedCount:expected.length,observedCount:observed?.length,status:eq(expected,observed)?'EQUAL':'DIFFERENT_OR_UNVERIFIED'});
   }
   const observedPayload=key=>y?(z?observeNativePayload(g,z,key):'unverified'):'missing';
   for(const key of ['opaque','opaqueRest'])if(g[key+'Bits']>0){
    const status=observedPayload(key);
    r.opaque.push({...head,key,bits:g[key+'Bits'],sourceDigest:g[key]?digest(Buffer.from(g[key],'hex')):null,observedDigest:z?.[key]?digest(Buffer.from(z[key],'hex')):null,status:status==='matched'?'byte-matched':status,referenceStatus:'unverified'});
   }
   if(Object.hasOwn(g,'modelerPayload'))r.modeler.push({...head,version:g.modelerVersion,sourceComplete:g.modelerPayloadComplete,sourceDigests:g.modelerPayload?.map(x=>x?digest(Buffer.from(x,'hex')):null),observedDigests:z?.modelerPayload?.map(x=>x?digest(Buffer.from(x,'hex')):null),status:observedPayload('modelerPayload')});
  }
  r.unitsEqual=a.units===b.units;r.sourceFamilies=[...new Set(a.objects.map(x=>x.type))].sort();r.status='OBSERVED';
 }catch(e){r.status='FAIL';r.reason=e.message;}
 results.push(r);await writeFile(resolve(out,row.id+'.relations.json'),JSON.stringify(r,null,2));
 const summary=summarize([r]);
 console.log(row.id,r.status,JSON.stringify(summary));
}
function summarize(rows){
 return Object.fromEntries(['relations','layerLinetype','ownedBlockLayout','opaque','modeler'].map(k=>{
   const checks=rows.flatMap(r=>r[k]),counts={};
   for(const check of checks)counts[check.status]=(counts[check.status]??0)+1;
   return [k,{checks:checks.length,equal:(counts.EQUAL??0)+(counts.matched??0),counts}];
 }));
}
const summary=summarize(results);
const relationshipFamilies={};
for(const row of results)for(const check of row.relations){
 const family=relationshipFamilies[check.kind]??={checks:0,equal:0};
 family.checks++;
 if(check.status==='EQUAL')family.equal++;
}
await writeFile(resolve(out,'summary.json'),JSON.stringify({cases:results.length,observed:results.filter(x=>x.status==='OBSERVED').length,families:[...new Set(results.flatMap(x=>x.sourceFamilies||[]))].sort(),summary,relationshipFamilies},null,2));
