import {productionTeePaths} from '../../core/engineering/production-tee.js';
import {resolveTeeRunPick,teePickOptions} from '../../core/engineering/tee-run-pick.js';
import {sceneXYZ} from '../../core/engineering/scene-axes.js';
import {branchPointerRegion,isBranchPlanView,portSnapPixels} from '../renderer/engineering-port-pick.js';
import {mountProductionTeePreview} from './production-tee-preview.js';

export {resolveTeeRunPick};

export function openProductionTeeTool({host,hud,renderer,getEngine,query,resolver,status,initialRun=null}){
  const engine=getEngine(),model=()=>engine.getState().model;
  if(!isBranchPlanView(renderer))renderer.setView('plan');
  const T=renderer.getThree(),overlay=new T.Group();
  renderer.addOverlayGroup(overlay);
  let revision=engine.getModelRevision(),closed=false,picking=false,applying=false;

  function clear(){
    while(overlay.children.length){
      const line=overlay.children[0];
      overlay.remove(line);line.geometry.dispose();line.material.dispose();
    }
    renderer.invalidatePresentation();
  }
  function draw(change){
    clear();
    for(const path of productionTeePaths(change)){
      const geometry=new T.BufferGeometry().setFromPoints(path.map(p=>new T.Vector3(...sceneXYZ(p.x,p.y,p.z))));
      const line=new T.Line(geometry,new T.LineBasicMaterial({color:0x24cdda,depthTest:false}));
      line.renderOrder=999;overlay.add(line);
    }
    renderer.invalidatePresentation();
  }
  const form=mountProductionTeePreview({host,resolver,close:()=>hud().cancel(),clear,draw,
    mark:p=>p?renderer.setSnapGlyph({mode:'END',point:p}):renderer.clearSnapGlyph(),
    preview:command=>engine.previewProductionTee(command),
    async apply(plan,options){
      applying=true;
      try{return await engine.applyBranchConnection(plan,options);}finally{applying=false;}
    },
    onApplied:receipt=>status('Tee and branch applied · revision '+receipt.revision,'ok')});

  async function pick(event,phase){
    if(phase!=='click'||closed||picking||!form.canPick())return;
    const region=branchPointerRegion(event,renderer,host),snapshot=model(),mode=form.mode();
    if(!region)return;
    picking=true;
    try{
      const result=await query(region.point,{mode:'plan',tolerance:region.tolerance,limit:20});
      if(closed||model()!==snapshot||form.mode()!==mode||!form.canPick())return;
      if(!result)return form.show('Pipe index is unavailable. Try the pick again.','problem');
      if(result.total>result.hits.length)return form.show('Zoom in to identify the intended pipe.','ask');
      const items=[],failures=new Set();
      for(const hit of result.hits){
        if(region.distance(hit.point)>portSnapPixels)continue;
        try{items.push(...teePickOptions(resolveTeeRunPick(snapshot,hit),mode));}
        catch(error){failures.add(error.message);}
      }
      form.offer(items,[...failures].join('. '));
    }finally{picking=false;}
  }
  const unsubscribe=engine.subscribe(()=>{
    const current=engine.getModelRevision();
    if(revision===current)return;
    revision=current;
    if(!applying)form.reset('Model changed. Pick the pipe again.');
  });
  if(initialRun)form.choose(initialRun);
  hud().showPathMode({tool:'production-tee',pointer:(event,phase)=>void pick(event,phase),closed(){
    closed=true;unsubscribe();form.dispose();renderer.removeOverlayGroup(overlay);
  }});
}
