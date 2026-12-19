// An analysis consumer needs centreline CP and branch-face BP. They are
// coordinate witnesses, not additional physical ports or a tee run.
const basis='ENGINEERING_OLET_ANALYSIS_DATUM';
const xyz=['x','y','z'];
const finite=p=>p&&xyz.every(k=>Number.isFinite(p[k]));
const near=(a,b)=>finite(a)&&finite(b)&&Math.hypot(...xyz.map(k=>a[k]-b[k]))<=1e-6;

export function publishOutletAnalysisDatums(adapter,component,owned,host,face,usedIds){
 if(owned.some(a=>['CP','BP','BRANCH_OUT','TEE_BRANCH_POINT'].includes(a.role)))return;
 for(const [role,point] of [['CP',host.centerlinePointMm],['BP',face.point]]){
  const stem=component.id+':ANALYSIS:'+role;let id=stem,n=0;
  while(usedIds.has(id))id=stem+':'+ ++n;
  usedIds.add(id);
  adapter.anchors.push({id,componentId:component.id,role,point:{...point},sourceField:basis,confidence:'EXACT_SOURCE',fallbackLevel:'',derivationMethod:'VALIDATED_EXPLICIT_OUTLET_HOST',diagnostics:[]});
  component.anchorIds=[...(component.anchorIds||[]),id];
 }
}

// The editor already has the physical root, face and hosted incidence.
// Drop only the two redundant points written by this publisher. Source
// points participating in any physical link, foreign datums, or an
// inconsistent pair are never silently removed.
export function omitRedundantOutletAnalysisDatums(adapter){
 const candidates=adapter.anchors.filter(a=>a.sourceField===basis);
 if(!candidates.length)return;
 const byId=new Map(adapter.anchors.map(a=>[a.id,a])),byOwner=new Map(),used=new Set();
 for(const a of candidates){if(!byOwner.has(a.componentId))byOwner.set(a.componentId,[]);byOwner.get(a.componentId).push(a);}
 for(const p of adapter.ports||[])used.add(p.anchorId);
 for(const s of adapter.segments||[])for(const k of ['startAnchorId','endAnchorId','supportAnchorId'])used.add(s[k]);
 for(const s of adapter.supports||[])used.add(s.supportAnchorId);
 for(const c of adapter.components)for(const l of c.derived?.engineeringTopologyLinks||[])for(const id of l.anchorIds||[])used.add(id);
 const drop=new Set();
 for(const c of adapter.components){
  const h=c.derived?.engineeringOutletHost,rows=byOwner.get(c.id),face=byId.get(h?.outletFaceAnchorId);
  if(c.type!=='OLET'||h?.kind!=='MIDSPAN_RADIAL_OUTLET'||h.confidence!=='EXPLICIT_ENGINEERING'||h.outletComponentId!==c.id||
     face?.componentId!==c.id||rows?.length!==2||rows.some(a=>used.has(a.id)||!c.anchorIds.includes(a.id)))continue;
  if(!near(rows.find(a=>a.role==='CP')?.point,h.centerlinePointMm)||!near(rows.find(a=>a.role==='BP')?.point,face.point))continue;
  for(const a of rows)drop.add(a.id);
  c.anchorIds=c.anchorIds.filter(id=>!drop.has(id));
 }
 if(drop.size)adapter.anchors=adapter.anchors.filter(a=>!drop.has(a.id));
}
