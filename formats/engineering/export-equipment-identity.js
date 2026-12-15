// Remap only typed live equipment ownership; historical source references
// remain provenance. Never infer a shell from a coincident point or tag.
export function remapEquipmentGeometry(geometry,renames){
 if(!geometry?.equipmentJoint&&!geometry?.equipmentJoints)return geometry;
 const remap=j=>({...j,shellId:renames.get(j.shellId)||j.shellId,nozzleId:renames.get(j.nozzleId)||j.nozzleId});
 return {...geometry,...(geometry.equipmentJoint?{equipmentJoint:remap(geometry.equipmentJoint)}:{}),...(geometry.equipmentJoints?{equipmentJoints:geometry.equipmentJoints.map(remap)}:{})};
}
export function remapEquipmentAttributes(attributes,renames){
 const key='ENGINEERING-SHELL-JOINT',raw=attributes?.[key];
 if(typeof raw!=='string')return attributes;
 let joint;try{joint=JSON.parse(raw);}catch{return attributes;}
 const shellId=renames.get(joint?.shellId);
 return shellId&&shellId!==joint.shellId?{...attributes,[key]:JSON.stringify({...joint,shellId})}:attributes;
}
