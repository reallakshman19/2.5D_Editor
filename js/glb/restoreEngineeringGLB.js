import {mayContainEngineeringProject,readEngineeringProject} from '../../formats/gltf/engineering-glb-project.js';
export async function restoreEngineeringGLB(file,workspace,isCurrent=()=>true,source=null){
 if(!workspace?.restoreProject)return false;
 const embedded=await (source?Promise.resolve(source):file.arrayBuffer()).then(buffer=>{
  if(!isCurrent()||!mayContainEngineeringProject(buffer))return null;
  return workspace.readGlbProject?workspace.readGlbProject(buffer):readEngineeringProject(buffer);
 }).catch(()=>null);
 if(!embedded||!isCurrent())return false;
 if(!globalThis.confirm('Open editable piping and saved reference geometry from GLB?'))return false;
 if(!isCurrent())return false;
 return workspace.restoreProject({...embedded,sourceCurrent:isCurrent});
}
