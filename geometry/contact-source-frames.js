import {supportPlateProfile} from '../core/engineering/support-plate.js';
import {componentOutsideDiameter} from '../core/engineering/physical-dimensions.js';
// Contact uses authored dimensions in double precision; render buffers can
// remain Float32. The scene convention is model (Y,Z,X), metres.
const scene=p=>[p.y,p.z,p.x],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>{const d=Math.hypot(...a);return d>0?a.map(v=>v/d):null;};
const matrix=(x,y,z,c)=>[...x,0,...y,0,...z,0,...c,1];
// Use the same authored plate frame as the display builder, without the
// intermediate Float32 BoxGeometry vertex rounding. No dimensions inferred.
export function rectangularSupportContactPacket(component){
 const p=supportPlateProfile(component);if(!p)return null;
 const y=unit(scene(p.normal)),sourceZ=unit(scene(p.direction));if(!y||!sourceZ)return null;
 const x=unit(cross(y,sourceZ));if(!x)return null;const z=cross(x,y);
 const h=[p.width/2000,p.thickness/2000,p.length/2000],positions=new Float64Array(24);
 for(let k=0;k<8;k++)for(let i=0;i<3;i++)positions[3*k+i]=h[i]*(k&(1<<i)?1:-1);
 const indices=Uint32Array.from([0,2,1,1,2,3,4,5,6,5,7,6,0,1,4,1,5,4,2,6,3,3,6,7,0,4,2,2,4,6,1,3,5,3,7,5]);
 return {geometry:{positions,indices,bounds:[...h.map(v=>-v),...h]},matrix:matrix(x,y,z,scene(p.center).map(v=>v/1000))};
}
// A cardinal source axis is exact, not a near-axis inferred by tolerance.
// Preserve the same radial orientation as setFromUnitVectors(Y, direction),
// but avoid the quaternion's residual off-axis coefficients on cardinal pipes.
export function cardinalPipeContactMatrix(component){
 const a=component.geometry?.ep1,b=component.geometry?.ep2,od=componentOutsideDiameter(component);
 if(!a||!b||!(od>0)||![...scene(a),...scene(b)].every(Number.isFinite))return null;
 const start=scene(a),end=scene(b),d=end.map((v,i)=>v-start[i]),axis=d.findIndex(v=>v!==0);
 if(axis<0||d.some((v,i)=>i!==axis&&v!==0))return null;
 const s=Math.sign(d[axis]),r=od/2000,l=Math.abs(d[axis])/1000,c=start.map((v,i)=>(v+d[i]/2)/1000);
 if(axis===0)return matrix([0,-s*r,0],[s*l,0,0],[0,0,r],c);
 if(axis===1)return matrix([s*r,0,0],[0,s*l,0],[0,0,r],c);
 return matrix([r,0,0],[0,0,s*l],[0,-s*r,0],c);
}
