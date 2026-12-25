// The outline of a pipe in Draft 2D: two lines beside its centre line, at its true width from wherever you look.
// The buffers hold the outline as it is seen from above. The graphics card turns it to the view, and picking does
// the same, so that a click meets the lines where they are drawn. For that every point of the outline also knows
// `axisPoint`, its place on the centre line, and `outlineSide`: along the pipe, as long as half its width, with
// the sign for the side.
import * as THREE from 'three';
// A pipe that points at you, within a tenth of a degree, has no sides. It keeps the outline from above.
const END_ON=.002;
const TURN=`
vec3 onAxis=(modelViewMatrix*vec4(axisPoint,1.)).xyz,alongPipe=mat3(modelViewMatrix)*outlineSide;
vec3 beside=cross(alongPipe,isPerspectiveMatrix(projectionMatrix)?-normalize(onAxis):vec3(0.,0.,1.));
if(length(beside)>${END_ON}*length(alongPipe)){mvPosition.xyz=onAxis+normalize(beside)*length(alongPipe);gl_Position=projectionMatrix*mvPosition;}`;
export class DraftOutlineMaterial extends THREE.LineBasicMaterial{
 onBeforeCompile(shader){shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 axisPoint;\nattribute vec3 outlineSide;').replace('#include <project_vertex>','#include <project_vertex>'+TURN);}
}
const look=new THREE.Vector3(),inverse=new THREE.Matrix4();
/** The `raycast` of a line with these two attributes. */
export function outlineRaycast(caster,hits){
 const g=this.geometry,above=g.attributes.position,axis=g.attributes.axisPoint.array,side=g.attributes.outlineSide.array,seen=above.array.slice(),end=3*Math.min(above.count,g.drawRange.start+g.drawRange.count);
 look.copy(caster.ray.direction).negate().transformDirection(inverse.copy(this.matrixWorld).invert());
 for(let i=0;i<end;i+=3){
  const x=side[i],y=side[i+1],z=side[i+2],bx=y*look.z-z*look.y,by=z*look.x-x*look.z,bz=x*look.y-y*look.x,l=Math.hypot(bx,by,bz),w=Math.hypot(x,y,z);
  if(l>END_ON*w){seen[i]=axis[i]+bx*w/l;seen[i+1]=axis[i+1]+by*w/l;seen[i+2]=axis[i+2]+bz*w/l;}
 }
 g.attributes.position=new THREE.BufferAttribute(seen,3);
 try{THREE.Line.prototype.raycast.call(this,caster,hits);}finally{g.attributes.position=above;}
}
/** A line, or separate pieces, along `points`; `axis` and `sides` as above, one for each point. */
export function outlineLine(points,axis,sides,color,pieces=false){
 const g=new THREE.BufferGeometry().setFromPoints(points),line=new (pieces?THREE.LineSegments:THREE.Line)(g,new DraftOutlineMaterial({color,depthTest:true,depthWrite:false}));
 for(const [name,list] of [['axisPoint',axis],['outlineSide',sides]])g.setAttribute(name,new THREE.Float32BufferAttribute(list.flatMap(p=>[p.x,p.y,p.z]),3));
 g.computeBoundingBox();g.boundingBox.expandByScalar(sides[0].length());g.boundingSphere=g.boundingBox.getBoundingSphere(new THREE.Sphere());line.raycast=outlineRaycast;
 return line;
}
