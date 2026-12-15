import {localDefinition,framePoint} from './construction-plane.js';
import {buildRegularPolygonVertices} from '../core/geometry/cad-primitive-generators.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function createClosedPlanarGuide(kind,points,options={}){
 if(!['RECTANGLE','POLYGON'].includes(kind)||points.length!==2||!points.every(finite))throw Error('Select two finite definition points');
 if(options.plane&&options.plane!=='XY'){const {frame,local}=localDefinition(points,options.plane),g=createClosedPlanarGuide(kind,local,{...options,plane:'XY'});return {...g,definition:points.map(p=>({...p})),vertices:g.vertices.map(p=>framePoint(frame,p))};}
 const [a,b]=points;
 if(a.z!==b.z)throw Error('Guide points must share the active XY plane');
 if(kind==='RECTANGLE'){
  if(a.x===b.x||a.y===b.y)throw Error('Rectangle needs nonzero width and height');
  return {kind,definition:points.map(p=>({...p})),closed:true,vertices:[{...a},{x:b.x,y:a.y,z:a.z},{...b},{x:a.x,y:b.y,z:a.z}]};
 }
 const sides=Number(options.sides);
 if(!Number.isInteger(sides)||sides<3||sides>64)throw Error('Enter polygon sides (3–64)');
 return {kind,definition:points.map(p=>({...p})),sides,closed:true,vertices:buildRegularPolygonVertices(a,b,sides,{inscribed:true})};
}
export const sampleClosedPlanarGuide=g=>[...g.vertices.map(p=>({...p})),{...g.vertices[0]}];
export function translateClosedPlanarGuide(g,d){const move=p=>({x:p.x+d.dx,y:p.y+d.dy,z:p.z+d.dz});return {...g,definition:g.definition.map(move),vertices:g.vertices.map(move)};}
