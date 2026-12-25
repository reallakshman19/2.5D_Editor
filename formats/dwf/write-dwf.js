// DWF files for Navisworks and Design Review. Runs in a worker.
import {HSF_SPEC,exportSceneToDwf} from './dwf3d-kernel.js';
import {solidScene} from './solid-scene.js';
// The views of the sheet hide lines behind parts, which is work for every edge.
const SHEET_TRIANGLES=400000;
/** @returns {{bytes:Uint8Array, parts:number, left:string[], open:number, triangles:number, sheet:boolean}} */
export function writeDwf({sheet=false,picture=true,date=new Date(),...model}){
 const {scene,left,open,parts}=solidScene(model);if(!parts)throw Error('none of these parts has a solid shape');
 let triangles=0;(function count(node){if(node.prototypeId)triangles+=scene.prototypes.get(node.prototypeId).audit.triangleCount;node.children?.forEach(count);})(scene.root);
 const drawn=sheet&&triangles<=SHEET_TRIANGLES;
 return {bytes:exportSceneToDwf(scene,{include2dSheet:drawn,includeThumbnail:picture,deterministicTimestampUtc:date.toISOString()},HSF_SPEC),parts,left,open,triangles,sheet:drawn};
}
