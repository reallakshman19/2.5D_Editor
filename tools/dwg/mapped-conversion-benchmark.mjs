// Engineering geometry oracle, distinct from the raw projected tag ledger.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {canonicalHandle} from '../../formats/dwg/identity.js';
import {args,digest} from './inventory.mjs';
const o=args(),out=resolve(o.out);await mkdir(out,{recursive:true});
const cases=JSON.parse(await readFile(o.sources)),results=[];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
for(const c of cases){
 const row={id:c.id,target:c.version};try{
  const sourceBytes=await readFile(resolve(o.root||'.',c.path)),source=DxfDocumentParser.parse(sourceBytes);
  row.sourceSHA=digest(sourceBytes);row.sourceUnits=source.units;row.sourceEntities=source.entityIndex.size;
  const dst=resolve(o.matrix,c.id+'.dwg'),bytes=await readFile(dst),dest=DxfDocumentParser.parse(await readFile(dst+'.native.dxf'));
  const receipt=JSON.parse(await readFile(dst+'.receipt.json')),mapping=new Map(receipt.writerReceipt?.mapping??(receipt.codec==='libredwg-native-recovery'?[...source.entityIndex.values()].map(e=>[canonicalHandle(e.handle),canonicalHandle(e.handle)]):[])),used=new Set();
  if(source.readOnly||dest.readOnly)throw Error('Source or independently read output projection is not editable');
  row.outputSHA=digest(bytes);row.outputUnits=dest.units;row.destinationEntities=dest.entityIndex.size;row.lineChecks=[];row.otherChecks=[];
  for(const e of source.entityIndex.values()){
   const h=canonicalHandle(e.handle),mapped=mapping.get(h),actual=mapped?dest.getEntity(mapped):null,unique=mapped&&!used.has(mapped);
   if(mapped)used.add(mapped);
   if(e.type==='LINE'){
    const expectedLength=dist(e.geometry.start,e.geometry.end),check={handle:h,mapped,expected:e.geometry,expectedLength,observed:actual?.geometry,observedLength:actual?.type==='LINE'?dist(actual.geometry.start,actual.geometry.end):null};
    if(unique&&actual?.type==='LINE'){
     check.endpointError=Math.max(dist(e.geometry.start,actual.geometry.start),dist(e.geometry.end,actual.geometry.end));
     check.lengthError=Math.abs(check.expectedLength-check.observedLength);
     check.sameLayer=e.layerId===actual.layerId;check.status=check.endpointError<=1e-8&&check.lengthError<=1e-8?'GEOMETRY_EQUAL':'DRIFT';
    }else check.status='UNMAPPED_OR_AMBIGUOUS';
    row.lineChecks.push(check);
   }else if(e.type==='INSERT'){
    const check={handle:h,mapped,type:e.type,receiverType:actual?.type??null,expected:e.geometry,observed:actual?.geometry,expectedBlock:e.attributes.blockName,observedBlock:actual?.attributes.blockName};
    const same=unique&&actual?.type==='INSERT'&&check.expectedBlock.toUpperCase()===check.observedBlock?.toUpperCase()&&
      ['insertionPoint','scale','extrusion'].every(k=>dist(e.geometry[k],actual.geometry[k])<=1e-8)&&Math.abs(e.geometry.rotation-actual.geometry.rotation)<=1e-8;
    check.status=same?'INSERT_TRANSFORM_EQUAL':'NOT_VERIFIED';row.otherChecks.push(check);
   }else row.otherChecks.push({handle:h,mapped,type:e.type,receiverType:actual?.type??null,status:unique&&actual?.type===e.type?'FAMILY_PRESENT_ONLY':'NOT_VERIFIED'});
  }
  row.unitEqual=source.units.insunits===dest.units.insunits;
  row.status='BOUNDED_LINE_GEOMETRY';
 }catch(e){row.status='FAIL';row.reason=e.message;}
 results.push(row);await writeFile(resolve(out,'geometry-matrix.json'),JSON.stringify(results,null,2));
}
console.log(JSON.stringify({cases:results.length,lineChecks:results.flatMap(r=>r.lineChecks||[]).length,lineEqual:results.flatMap(r=>r.lineChecks||[]).filter(r=>r.status==='GEOMETRY_EQUAL').length,unitsEqual:results.filter(r=>r.unitEqual).length}));
