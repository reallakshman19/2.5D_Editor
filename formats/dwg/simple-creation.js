import {DxfDocumentParser} from '../dxf/parser/dxf-document-parser.js';
import {parseNumber} from '../dxf/parser/entity-codecs/codec-utils.js';
const xyz=p=>[p?.x,p?.y,p?.z??0];
const rad=x=>x*Math.PI/180;
// The visual parser deliberately tolerates missing pairs; a binary encoder
// must not turn a malformed declaration into an apparently successful copy.
function verifyPolylineTags(entity){
 const tags=entity.source.rawTags,declared=tags.filter(t=>t.code===90);
 if(declared.length!==1||!/^[+]?\d+$/.test(declared[0].value.trim())||Number(declared[0].value)!==entity.geometry.vertices.length)throw Error('LWPOLYLINE declared vertex count does not match actual vertices');
 let fields=null,count=0;
 for(const t of tags){
   if(t.code===10){if(fields&&!fields.has(20))throw Error('LWPOLYLINE missing vertex Y coordinate');fields=new Set();count++;}
   if(![10,20,40,41,42].includes(t.code))continue;
   if(!fields||fields.has(t.code)||!Number.isFinite(parseNumber(t.value)))throw Error('LWPOLYLINE malformed vertex fields');
   fields.add(t.code);
 }
 if(!fields||!fields.has(20)||count!==entity.geometry.vertices.length)throw Error('LWPOLYLINE incomplete vertex coordinates');
}
export function simpleGeometryInput(bytes,{extended=false}={}){
 const doc=DxfDocumentParser.parse(bytes);
 if(doc.readOnly)throw Error('Invalid CAD projection');
 const model=doc.modelSpace.filter(e=>!e.state.deleted);
 if(model.length!==doc.entityIndex.size)throw Error('Simple geometry copy cannot represent blocks, paper space or child entities; original retained');
 const items=model.map(e=>{
   const g=e.geometry,n=g.extrusion;
   if(n&&(n.x!==0||n.y!==0||n.z!==1))throw Error('Simple copy does not support non-default extrusion: '+e.type);
   const thickness=Number(e.source.rawTags.find(t=>t.code===39)?.value??0);
   if(!Number.isFinite(thickness)||thickness!==0&&!(extended&&e.type==='LWPOLYLINE'))throw Error('Simple copy cannot preserve thickness: '+e.type);
   let values;
   if(e.type==='LINE')values=[...xyz(g.start),...xyz(g.end)];
   else if(e.type==='CIRCLE')values=[...xyz(g.center),g.radius];
   else if(e.type==='ARC')values=[...xyz(g.center),g.radius,rad(g.startAngle),rad(g.endAngle)];
   else if(e.type==='POINT')values=xyz(g.point||g.position);
   else if(extended&&e.type==='ELLIPSE'){
     values=[...xyz(g.center),...xyz(g.majorAxis),g.ratio,g.startParam,g.endParam];
     if(!(g.ratio>0&&g.ratio<=1)||Math.hypot(...xyz(g.majorAxis))===0)throw Error('Invalid ellipse geometry');
   }else if(extended&&e.type==='LWPOLYLINE'){
     verifyPolylineTags(e);
     const flags=e.attributes.flags;
     if(!Number.isInteger(flags)||(flags&~129)!==0||g.vertices.length<2)throw Error('Unsupported polyline flags or cardinality');
     values=[flags,g.elevation,g.constantWidth,thickness,...g.vertices.flatMap(v=>[v.x,v.y,v.bulge,v.startWidth,v.endWidth])];
   }else throw Error('Simple geometry copy cannot represent '+e.type);
   if(!values.every(Number.isFinite))throw Error('Invalid geometry: '+e.handle);
   return {type:e.type,values,sourceHandle:e.handle,sourceLayer:e.layerId};
 });
 return {units:doc.units.insunits,items};
}
export function verifySimpleGeometry(expected,inventory){
 const actual=inventory.objects.filter(x=>x.entity&&x.space==='model'&&!['BLOCK','ENDBLK'].includes(x.type));
 if(actual.some(x=>!['LINE','CIRCLE','ARC','POINT'].includes(x.type)))throw Error('Unexpected model entity in geometry-only output');
 const geometry=o=>o.type==='LINE'?[...o.start,...o.end]:o.type==='CIRCLE'?[...o.center,o.radius]:o.type==='ARC'?[...o.center,o.radius,...o.angles]:o.point;
 if(actual.length!==expected.items.length||inventory.units!==expected.units)throw Error('Simple DWG output geometry count/units mismatch');
 for(let i=0;i<actual.length;i++){
   const a=actual[i],b=expected.items[i],values=geometry(a);
   if(a.type!==b.type||values.length!==b.values.length||values.some((v,j)=>{if(!Number.isFinite(v))return true;const delta=v-b.values[j];return Math.abs(a.type==='ARC'&&j>=4?Math.atan2(Math.sin(delta),Math.cos(delta)):delta)>1e-8;}))throw Error('Simple DWG geometry differs at item '+i+': '+JSON.stringify({expected:b.values,actual:values}));
 }
}

// Separate reader's projection comparison; excludes new handles by contract.
export function verifyProjectedGeometry(expected,projection){
 const actual=simpleGeometryInput(projection,{extended:true});
 if(actual.units!==expected.units||actual.items.length!==expected.items.length)throw Error('Geometry-copy projection count/units mismatch');
 for(let i=0;i<actual.items.length;i++){
   const a=actual.items[i],b=expected.items[i];
   if(a.type!==b.type||a.sourceLayer!=='0'||a.values.length!==b.values.length)throw Error('Geometry-copy projection type/layer mismatch at item '+i);
   if(a.values.some((v,j)=>{const delta=v-b.values[j];return !Number.isFinite(v)||Math.abs(a.type==='ARC'&&j>=4?Math.atan2(Math.sin(delta),Math.cos(delta)):delta)>1e-8;}))throw Error('Geometry-copy projection differs at item '+i);
 }
}
