import * as THREE from 'three';

const triangleBatch=256;
const minimumTriangles=12000;
const indexed=new WeakMap();
const wrapped=new WeakSet();

function prepare(geometry){
 const positions=geometry.attributes.position,index=geometry.index,count=index?.count??positions?.count??0;
 if(count<minimumTriangles*3)return null;
 const prior=indexed.get(geometry);
 if(prior)return prior;
 const entry={ready:false,groups:[]},point=new THREE.Vector3();
 indexed.set(geometry,entry);
 let start=0;
 const idle=callback=>globalThis.requestIdleCallback?requestIdleCallback(callback,{timeout:250}):setTimeout(callback,0);
 function build(){
  const deadline=performance.now()+6;
  do{
   const end=Math.min(count,start+triangleBatch*3),bounds=new THREE.Box3();
   for(let i=start;i<end;i++)bounds.expandByPoint(point.fromBufferAttribute(positions,index?index.getX(i):i));
   entry.groups.push({start,end,bounds});start=end;
  }while(start<count&&performance.now()<deadline);
  if(start<count)idle(build);else entry.ready=true;
 }
 idle(build);
 return entry;
}

export function accelerateStaticReferencePicking(mesh){
 if(wrapped.has(mesh)||mesh.isInstancedMesh||mesh.isSkinnedMesh||mesh.morphTargetInfluences?.length||!mesh.geometry)return;
 const geometry=mesh.geometry,entry=prepare(geometry);
 if(!entry)return;
 wrapped.add(mesh);
 const raycast=mesh.raycast;
 const ray=new THREE.Ray(),inverse=new THREE.Matrix4();
 mesh.raycast=function(raycaster,hits){
  if(!entry.ready||this.geometry!==geometry){raycast.call(this,raycaster,hits);return;}
  inverse.copy(this.matrixWorld).invert();ray.copy(raycaster.ray).applyMatrix4(inverse);
  const range=geometry.drawRange,start=range.start,count=range.count,end=start+count;
  if(start%3!==0||Number.isFinite(count)&&count%3!==0||geometry.groups.some(group=>group.start%3!==0||group.count%3!==0)){
   raycast.call(this,raycaster,hits);return;
  }
  try{
   for(const part of entry.groups){
    if(part.end<=start||part.start>=end||!ray.intersectsBox(part.bounds))continue;
    const from=Math.max(start,part.start),to=Math.min(end,part.end);
    geometry.setDrawRange(from,to-from);
    raycast.call(this,raycaster,hits);
   }
  }finally{geometry.setDrawRange(start,count);}
 };
}
