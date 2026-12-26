import {createProject} from '../core/engineering/project-format.js';

export function indexedFixture({routes=8,spans=12,detail=0}={}){
 const physical={size:'100',schedule:'40',odMm:114.3,wallThicknessMm:6.02,material:'A106-B',endType:'BW'};
 const model={routes:[],components:[],guides:[],connections:[],specifications:[],projectDefaults:{size:'100'},
  userSource:{basis:'Synthetic P5 verification',literal:'Keep the source field and its Unicode text. Δ 🚧'}};
 let seed=0x9e3779b9;
 function detailText(){
  let s='';
  while(s.length<detail){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;s+=(seed>>>0).toString(36).padStart(7,'0');}
  return s.slice(0,detail);
 }
 for(let i=0;i<routes;i++){
  const first=i===0,bound=i===routes-1,id=first?'feed-A':bound?'feed-B':'line-'+i;
  const x=bound?spans*100:0,y=first||bound?0:(i+1)*2500,z=500;
  const nodes=Array.from({length:spans+1},(_,j)=>({id:'node-'+j,x:x+j*100,y,z}));
  const segments=Array.from({length:spans},(_,j)=>({id:'span-'+j,from:nodes[j].id,to:nodes[j+1].id,kind:'PIPE',
   ...(j===0?{properties:{material:'OCCURRENCE GRADE'}}:{}),...(detail?{sourceTrace:detailText()}:{})}));
  model.routes.push({id,spec:{...physical,pipeline:'Witness '+id},nodes,segments,engineering:[],sourceRevision:'fixture-v1'});
 }
 model.connections.push({id:'across-page-link',a:{routeId:'feed-A',nodeId:'node-'+spans},b:{routeId:'feed-B',nodeId:'node-0'},gapAtLink:0});
 model.components.push({id:'vessel-scope-witness',type:'EQUIPMENT-SHELL',label:'Retained independent equipment',fixed:true,
  geometry:{ep1:{x:0,y:-4000,z:1100},ep2:{x:1800,y:-4000,z:1100},origin:{x:900,y:-4000,z:1100},odMm:900,wallThicknessMm:12}});
 model.guides.push({id:'source-guide',type:'LINE',points:[{x:10,y:20,z:0},{x:50,y:20,z:0}],attributes:{sourceNote:'Retained guide'}});
 const project=createProject({model,selection:{ids:[]}},'P5 Indexed Witness');
 return {project,spans:routes*spans,terminal:'node-'+spans};
}
