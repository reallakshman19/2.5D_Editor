import {minimumNavigationPipes,PipeNavigationPresentation} from './pipe-navigation-presentation.js';

/** Publish one scene frame and retain only the latest timing sample. */
export function publishSceneFrame(renderer) {
    const start=performance.now();
    // Native CAD has no piping LOD or fitting-overview work after scene clear.
    const height=renderer._lastViewportH||renderer._container.clientHeight;
    const protectedIds=new Set(renderer._selectedEntityIds||[]);for(const highlighter of [renderer._highlighter,renderer._hoverHighlighter])for(const id of highlighter?.entityIds?.()||[])protectedIds.add(id);
    let navigation=null;
    if(!renderer._isCadMode){
        const policy=renderer._engineeringSettings?.get(),batches=renderer._pipeBatches,camera=renderer._camera;
        if(renderer._pipeNavigation||batches.size>=minimumNavigationPipes&&policy?.pipeNavigationOverview!==0){
            renderer._pipeNavigation||=new PipeNavigationPresentation(renderer._meshGroup);
            batches.flushBounds();
            const moving=renderer._cameraRevision.changed(camera);
            navigation=renderer._pipeNavigation.update(batches,camera,start,policy,moving,protectedIds);
        }
        if(!navigation?.coarse)batches.updateLod(camera,height,start,navigation?.refine);
        renderer._componentRoots?.overview?.update(camera,height,{threshold:policy?.fittingOverviewThresholdPx??2,enabled:renderer._visualProfile==='3d',protectedIds,isProtected:id=>protectedIds.has(id),policy});
    }
    const lodEnd=performance.now();
    renderer._renderer?.render?.(renderer._scene, renderer._camera);
    const submitEnd=performance.now();
    renderer._renderDirty=false;renderer._engineeringFrames++;renderer._cameraRevision.capture(renderer._camera);
    // Engineering component labels are owned by the dedicated label group.
    // Keep native CAD and external overlay traversal unchanged.
    const labelPublished=renderer._labelPublication.update(renderer,protectedIds,Boolean(navigation?.coarse));
    const end=performance.now(),info=renderer._renderer?.info?.render;
    renderer._lastFrameProfile={frame:renderer._engineeringFrames,lodMs:lodEnd-start,webglSubmissionMs:submitEnd-lodEnd,labelAndCameraMs:end-submitEnd,labelPublished,labelStats:{...renderer._labelPublication.stats},navigation:renderer._pipeNavigation?{...renderer._pipeNavigation.stats}:null,totalCpuMs:end-start,triangles:info?.triangles??null,lines:info?.lines??null,drawCalls:info?.calls??null};
}
