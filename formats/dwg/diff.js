import {DxfDocumentParser} from '../dxf/parser/dxf-document-parser.js';
import {canonicalHandle,inventoryIndex,projectionSpaceMatches} from './identity.js';
const point=(record,codes)=>codes.map(code=>Number(record.rawTags.find(t=>t.code===code)?.value??0));
const fields={
  LINE:{start:[10,20,30],end:[11,21,31]},
  CIRCLE:{center:[10,20,30],radius:[40]},
  ARC:{center:[10,20,30],radius:[40],angles:[50,51]},
  POINT:{point:[10,20,30]},
  INSERT:{rotation:[50]},
};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const tokenKey=(record,exclude=[])=>record.rawTags.filter(t=>!exclude.includes(t.code)).map(t=>[t.code,t.value]);
const equalNumber=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8;
const radians=(type,key,value)=>(type==='INSERT'&&key==='rotation'||type==='ARC'&&key==='angles')?value.map(x=>x*Math.PI/180):value;
export function diffProjection(original,edited,inventory){
  const a=DxfDocumentParser.parse(original),b=DxfDocumentParser.parse(edited);
  const {out}=inventoryIndex(inventory),patches=[],issues=[];
  const report=(code,handleHex,entityType,message)=>issues.push({code,stage:'diff',handleHex,entityType,outcome:'unknown',message});
  if(a.readOnly||b.readOnly){report('PROJECTION_PARSE',null,null,'DXF projection invalid');return {patches,issues};}
  const ar=a.raw.records,br=b.raw.records;
  const aRoots=new Set(a.entities.map(e=>e.id)),bRoots=new Set(b.entities.map(e=>e.id));
  if(ar.length!==br.length){report('STRUCTURAL_EDIT',null,null,'Added/deleted records require explicit conversion copy');return {patches,issues};}
  for(let i=0;i<ar.length;i++){
    const x=ar[i],y=br[i];
    if(same(tokenKey(x),tokenKey(y)))continue;
    const h=canonicalHandle(x.handle),source=out.get(h),spec=fields[x.type];
    if(!h||h!==canonicalHandle(y.handle)||x.type!==y.type||!source?.entity||source.type!==x.type||!spec){
      report('UNSUPPORTED_EDIT',h,x.type,'Non-mapped or unsupported record changed');continue;
    }
    const dx=a.getEntity(h),dy=b.getEntity(h);
    if(!dx||!dy||(dx.ownerHandle&&canonicalHandle(dx.ownerHandle)!==canonicalHandle(source.ownerHex))||
      dx.ownerHandle!==dy.ownerHandle){
      report('IDENTITY_MISMATCH',h,x.type,'Owner or identity is not unique');continue;
    }
    if(!projectionSpaceMatches(dx,source,aRoots)||!projectionSpaceMatches(dy,source,bRoots)){
      report('SPACE_MISMATCH',h,x.type,'Native and projected model/paper/owned spaces disagree');continue;
    }
    const allowed=Object.values(spec).flat();
    if(!same(tokenKey(x,allowed),tokenKey(y,allowed))){
      report('UNSUPPORTED_FIELDS',h,x.type,'Other geometry, styles, or relationships changed');continue;
    }
    for(const [key,codes] of Object.entries(spec)){
      const p=radians(x.type,key,point(x,codes)),q=radians(x.type,key,point(y,codes));
      if(same(p,q))continue;
      const actual=Array.isArray(source[key])?source[key]:[source[key]];
      if(actual.length!==p.length||!p.every((v,j)=>(key==='angles'?equalNumber(Math.atan2(Math.sin(v-actual[j]),Math.cos(v-actual[j])),0):equalNumber(v,actual[j])))||!q.every(Number.isFinite)){
        report('GEOMETRY_MISMATCH',h,x.type,'Native baseline and projected field disagree');continue;
      }
      patches.push({ref:{handleHex:h,ownerHex:source.ownerHex,space:source.space},entityType:x.type,field:key,before:actual,after:q});
    }
  }
  return {patches,issues};
}
