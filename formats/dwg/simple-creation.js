import {DxfDocumentParser} from '../dxf/parser/dxf-document-parser.js';
const xyz=p=>[p?.x,p?.y,p?.z??0];
const rad=x=>x*Math.PI/180;
export function simpleGeometryInput(bytes){
 const doc=DxfDocumentParser.parse(bytes);
 if(doc.readOnly)throw Error('Invalid CAD projection');
 const model=doc.modelSpace.filter(e=>!e.state.deleted);
 if(model.length!==doc.entityIndex.size)throw Error('Simple geometry copy cannot represent blocks, paper space or child entities; original retained');
 const items=model.map(e=>{
   const g=e.geometry,n=g.extrusion;
   if(n&&(n.x!==0||n.y!==0||n.z!==1))throw Error('Simple copy does not support non-default extrusion: '+e.type);
   let values;
   if(e.type==='LINE')values=[...xyz(g.start),...xyz(g.end)];
   else if(e.type==='CIRCLE')values=[...xyz(g.center),g.radius];
   else if(e.type==='ARC')values=[...xyz(g.center),g.radius,rad(g.startAngle),rad(g.endAngle)];
   else if(e.type==='POINT')values=xyz(g.point||g.position);
   else throw Error('Simple geometry copy cannot represent '+e.type);
   if(!values.every(Number.isFinite))throw Error('Invalid geometry: '+e.handle);
   return {type:e.type,values,sourceHandle:e.handle,sourceLayer:e.layerId};
 });
 return {units:doc.units.insunits,items};
}
export function verifySimpleGeometry(expected,inventory){
 const actual=inventory.objects.filter(x=>x.entity&&x.space==='model'&&['LINE','CIRCLE','ARC','POINT'].includes(x.type));
 const geometry=o=>o.type==='LINE'?[...o.start,...o.end]:o.type==='CIRCLE'?[...o.center,o.radius]:o.type==='ARC'?[...o.center,o.radius,...o.angles]:o.point;
 if(actual.length!==expected.items.length||inventory.units!==expected.units)throw Error('Simple DWG output geometry count/units mismatch');
 for(let i=0;i<actual.length;i++){
   const a=actual[i],b=expected.items[i],values=geometry(a);
   if(a.type!==b.type||values.length!==b.values.length||values.some((v,j)=>{if(!Number.isFinite(v))return true;const delta=v-b.values[j];return Math.abs(a.type==='ARC'&&j>=4?Math.atan2(Math.sin(delta),Math.cos(delta)):delta)>1e-8;}))throw Error('Simple DWG geometry differs at item '+i+': '+JSON.stringify({expected:b.values,actual:values}));
 }
}
