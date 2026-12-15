import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {outletProfileJoint} from '../core/engineering/catalogue-branch-outlet.js';
export const p=(x,y=0,z=0)=>({x,y,z});
export const pipe=(id,a,b)=>({id,type:'PIPE',geometry:{ep1:a,ep2:b,bore:200,odMm:219.1,wallThicknessMm:8.18},attributes:{SIZE:'NPS8',SCHEDULE:'40','MATERIAL-DENSITY-KG-M3':7850}});
export function hostedGraph({coincident=false}={}){
 const host=pipe('H',p(0),p(1000)),profile=outletProfileJoint({hostId:'H',outletId:'O',a:p(0),b:p(1000),stationMm:500,hostOdMm:219.1,hostWallMm:8.18,bodyOdMm:60.3,boreMm:52.48,riseMm:50,direction:p(0,1)});
 if(!profile)throw Error('Physical fixture geometry not valid');
 host.geometry={...host.geometry,equipmentJoint:profile.joint};
 const outlet={id:'O',type:'OLET',geometry:{ep1:profile.root,ep2:profile.face,odMm:60.3,wallThicknessMm:3.91,bore:50,equipmentJoint:profile.joint},attributes:{SIZE:'NPS2','ENGINEERING-OUTLET-PROFILE':'AUTHORED_STRAIGHT_BORE',WEIGHT:1.2}};
 const drain={...pipe('D',profile.face,p(500,1159.55)),geometry:{ep1:profile.face,ep2:p(500,1159.55),bore:50,odMm:60.3,wallThicknessMm:3.91},attributes:{SIZE:'NPS2',SCHEDULE:'40','MATERIAL-DENSITY-KG-M3':7850}};
 const items=[host,outlet,drain,...(coincident?[pipe('H2',p(0),p(1000))]:[])],g=pcfComponentsToCeg(items,{graphOnly:true}).graph;
 const anchor=(id,role)=>g.components[id].anchorIds.find(k=>g.anchors[k].role===role);
 return {...g,topologyLinks:[{anchorIds:[anchor('O','EP2'),anchor('D','EP1')]}]};
}
export function elbowGraph(preview=false){
 const a=pipe('A',p(0),p(preview?1300:1000)),b=pipe('B',p(1300,preview?0:300),p(1300,1300)),elbow={id:'E',type:'ELBOW',geometry:{ep1:p(1000),cp:p(1300),ep2:p(1300,300),odMm:219.1,wallThicknessMm:8.18,bore:200},attributes:{SIZE:'NPS8',SCHEDULE:'40',WEIGHT:12,...(preview?{PREV_SEGMENT_ID:'A',NEXT_SEGMENT_ID:'B'}:{})}};
 const g=pcfComponentsToCeg([a,b,elbow],{graphOnly:true}).graph,anchor=(id,role)=>g.components[id].anchorIds.find(k=>g.anchors[k].role===role);
 return {...g,topologyLinks:preview?[{anchorIds:[anchor('A','EP2'),anchor('B','EP1')]}]:[{anchorIds:[anchor('A','EP2'),anchor('E','EP1')]},{anchorIds:[anchor('E','EP2'),anchor('B','EP1')]}]};
}
