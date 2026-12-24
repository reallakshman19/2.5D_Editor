// Reuse the editor's material-shell/BSP kernel, with its metre-based numerical
// contract. Geometry exchange stays mm. Explicit settings bound computation.
import {validateBody,makeBody,FRAME,IDENTITY_BASIS} from '../vendor/geometry-contract/geometry-contract.mjs';
import {tessellateAsset} from './geometry-solid-kernel.js';
import {authoredShellGroups} from '../vendor/solid-boolean/closed-shell-containment.js';
import {materialShells} from '../vendor/solid-boolean/material-shell-topology.js';
import {solidMeshBoolean} from '../vendor/solid-boolean/solid-mesh-boolean.js';

export function operationSettings(settings){
 const {toleranceMm,maxWork,tessellation}=settings||{};
 if(!Number.isFinite(toleranceMm)||toleranceMm<=0||!Number.isSafeInteger(maxWork)||maxWork<=0)throw Error('Explicit positive tolerance (mm) and integer work budget required');
 return {tolerance:toleranceMm/1000,maxWork,tessellation};
}
function triangles(body,settings,origin){
 const {asset,transform}=validateBody(body),mesh=tessellateAsset(asset,settings.tessellation),{basis}=transform;
 if(mesh.topology!=='closed')throw Error('Physical material operation requires a closed shell');
 const pts=[];for(let i=0;i<mesh.positionsMm.length;i+=3){const [x,y,z]=mesh.positionsMm.slice(i,i+3);pts.push(basis.x.map((v,k)=>(transform.originMm[k]-origin[k]+v*x+basis.y[k]*y+basis.z[k]*z)/1000));}
 const rows=[];for(let i=0;i<mesh.indices.length;i+=3)rows.push({points:mesh.indices.slice(i,i+3).map(j=>pts[j])});return rows;
}
export function inspectMaterialBoundary(body,config){
 const settings=operationSettings(config),origin=body.transform.originMm,rows=triangles(body,settings,origin),groups=authoredShellGroups(rows,settings.tolerance);
 if(!groups)throw Error('Open or inconsistent authored material boundary');
 let work=0;const ctx={eps:settings.tolerance,remaining:()=>settings.maxWork-work,consume(n){work+=n;if(work>settings.maxWork)throw Error('Configured material validation work limit reached');}};
 const m=materialShells(groups,ctx);return {volumeMm3:m.volume*1e9,shells:groups.length,work};
}
export function computeMaterialBoolean(left,right,operation,{id,role,config,sourceIds}){
 if(left.role!=='physical'||right.role!=='physical')throw Error('Select two physical boundaries');
 const settings=operationSettings(config),origin=left.transform.originMm;
 const output=solidMeshBoolean(triangles(left,settings,origin),triangles(right,settings,origin),operation,{tolerance:settings.tolerance,maxWork:settings.maxWork,measureBoundary:false});
 if(!output.complete)throw Error(output.warning);
 if(!output.indices.length)return {body:null,volumeMm3:0,warning:'Empty material result; operands retained',work:output.work};
 const asset={kind:'mesh',frame:FRAME,parameters:{positionsMm:output.positions.map(x=>x*1000),indices:output.indices,topology:'closed'},resolution:{method:'material Boolean',operation,operands:[left.geometryRef,right.geometryRef],sourceIds,settings:config,volumeMm3:output.volumeM3*1e9,warning:output.boundaryWarnings.join('; ')}};
 const body=makeBody({id,role,transform:{originMm:[...origin],basis:IDENTITY_BASIS},asset,provenance:'explicit tessellated material '+operation+'; operands retained'});
 // Recheck output topology using the same material validity contract.
 const verified=inspectMaterialBoundary(body,config);
 return {body,volumeMm3:verified.volumeMm3,computedVolumeMm3:output.volumeM3*1e9,warning:output.boundaryWarnings.join('; '),work:output.work+verified.work};
}
