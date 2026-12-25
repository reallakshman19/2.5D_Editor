// The lines of a drawing as parts of a DWF file: a thin square bar for each line, one part for each entity,
// under its layer. The 3D side of the format has no plain lines that every viewer picks and measures.
const FINE=1500,KINDS={text:'text',mtext:'text',attrib:'text',attdef:'text',point:'point',dimension:'dimension',unknown:'other entity'};
const TYPES={line:'Line',polyline:'Polyline',lwpolyline:'Polyline',arc:'Arc',circle:'Circle',ellipse:'Ellipse',spline:'Spline',solid:'Face',hatch:'Hatch',leader:'Leader'};
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);

/** The lines and faces of one drawn entity, in drawing units. Null: it has none. */
function drawn(prim){
 const paths=[],faces=[],path=list=>{const p=(list||[]).filter(finite);if(p.length>1)paths.push(p);},ring=list=>{const p=(list||[]).filter(finite);if(p.length>2)paths.push([...p,p[0]]);};
 if(prim.unbounded)return null;
 switch(prim.type){
  case 'solid':if(prim.triangles?.length)faces.push(...prim.triangles);else path(prim.points);break;
  case 'polyline':case 'lwpolyline':if(prim.strokeTriangles?.length){faces.push(...prim.strokeTriangles);for(const s of prim.strokeCenterlineSegments||[])path(s.points);}else path(prim.points);break;
  case 'hatch':for(const b of prim.boundaries||[])ring(b.points);break;
  case 'leader':path(prim.points);if(prim.arrow)ring([prim.arrow.tip,prim.arrow.left,prim.arrow.right]);break;
  case 'line':path(prim.points?.length>1?prim.points:[prim.start,prim.end]);break;
  case 'arc':case 'circle':case 'ellipse':case 'spline':path(prim.points);break;
 }
 return paths.length||faces.length?{paths,faces}:null;
}
/** A square bar from a to b: eight corners, twelve triangles. */
function bar(mesh,a,b,half){
 const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],length=Math.hypot(...d);if(!(length>1e-6))return;
 const [x,y,z]=d.map(v=>v/length),flat=Math.hypot(x,y),u=flat>1e-9?[-y/flat,x/flat,0]:[1,0,0],v=[y*u[2]-z*u[1],z*u[0]-x*u[2],x*u[1]-y*u[0]],first=mesh.positions.length/3;
 for(const p of [a,b])for(const [s,t] of [[-1,-1],[1,-1],[1,1],[-1,1]])mesh.positions.push(...p.map((c,k)=>c+half*(s*u[k]+t*v[k])));
 for(const [i,j,k,l] of [[3,2,1,0],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]])mesh.indices.push(first+i,first+j,first+k,first+i,first+k,first+l);
}
/**
 * @param {Object[]} primitives of the drawing as it is shown (formats/dxf/render)
 * @param {{mmPerUnit?:number, selection?:Set<string>}} options
 * @returns {{rows:Object[], left:Map<string,number>}} `left` counts what has no lines, such as text
 */
export function drawingRows(primitives,{mmPerUnit=1,selection=null}={}){
 const entities=new Map(),left=new Map(),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],at=p=>[p.x,p.y,p.z||0].map(v=>v*mmPerUnit);
 for(const prim of primitives){
  const id=prim.sourceEntityId;if(selection&&!selection.has(id))continue;
  const shape=drawn(prim);if(!shape){const kind=prim.unbounded?'construction line':KINDS[prim.type]||'other entity';left.set(kind,(left.get(kind)||0)+1);continue;}
  const paths=shape.paths.map(p=>p.map(at)),faces=shape.faces.map(f=>f.map(at));for(const list of [...paths,...faces])for(const p of list)for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}
  if(!entities.has(id))entities.set(id,{id,block:prim.occurrence?.leafEntityId!==id,type:prim.sourceType||prim.type,layer:prim.layer||'0',rgb:prim.style?.rgb??prim.style?.color,paths:[],faces:[]});
  const e=entities.get(id);e.paths.push(...paths);e.faces.push(...faces);
 }
 // As thin as a line looks when the whole drawing is on the screen.
 const half=Math.max(.05,Math.hypot(...max.map((v,k)=>v-min[k]))/FINE/2),rows=[];
 for(const e of entities.values()){
  const mesh={positions:[],indices:[]};for(const p of e.paths)for(let i=0;i+1<p.length;i++)bar(mesh,p[i],p[i+1],half);
  for(const f of e.faces){const first=mesh.positions.length/3;for(const p of f)mesh.positions.push(...p);for(let i=1;i+1<f.length;i++)mesh.indices.push(first,first+i,first+i+1);}
  if(!mesh.indices.length)continue;const kind=e.block?'Block':TYPES[String(e.type).toLowerCase()]||'Line',value=typeof e.rgb==='number'?'#'+(e.rgb&0xffffff).toString(16).padStart(6,'0'):e.rgb;
  // White lines are made for a dark screen; a viewer often has a white page.
  rows.push({id:e.id,groups:['Drawing',e.layer],name:kind,color:/^#[0-9a-f]{6}$/i.test(value)&&!/^#f{6}$/i.test(value)?value:'#404040',part:{Type:'DRAWING-LINE',Layer:e.layer},properties:{KIND:kind},mesh:{positions:Float64Array.from(mesh.positions),indices:Uint32Array.from(mesh.indices)}});
 }
 return {rows,left};
}
