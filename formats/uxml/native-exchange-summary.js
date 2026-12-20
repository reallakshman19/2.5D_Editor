// WT-01 E-53: fill the exchange fields the vendored adapter leaves empty.
// (a) segment length from its two anchor points, (b) one Pipelines item per
// line reference, (c) a diagnostic for a SPRING support with no rate entered.
// Pure: no renderer, catalogue or DOM dependencies.
const finitePoint=p=>!!p&&[p.x,p.y,p.z].every(Number.isFinite);
const mm=v=>Math.round(v*1000)/1000;
const nonEmpty=v=>v!==null&&v!==undefined&&v!=='';

export function publishSegmentLengths(adapter){
 const points=new Map((adapter.anchors||[]).filter(Boolean).map(a=>[a.id,a.point]));
 return {...adapter,segments:(adapter.segments||[]).map(s=>{
  if(s.length!=null||!s.startAnchorId||!s.endAnchorId)return s;
  const a=points.get(s.startAnchorId),b=points.get(s.endAnchorId);
  return finitePoint(a)&&finitePoint(b)?{...s,length:mm(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)),lengthUnit:s.lengthUnit||'MM'}:s;
 })};
}

// Lines exist in the source only as each component's pipelineRef. Group them so
// a receiver can list lines without scanning components. Existing items win.
export function publishPipelines(adapter){
 if(adapter.pipelines?.length)return adapter;
 const lines=new Map(),pipeLength=new Map();
 for(const c of adapter.components||[]){
  const ref=String(c.pipelineRef||'').trim();if(!ref)continue;
  if(!lines.has(ref))lines.set(ref,[]);lines.get(ref).push(c.id);
 }
 const lineOf=new Map();for(const [ref,ids] of lines)for(const id of ids)lineOf.set(id,ref);
 for(const s of adapter.segments||[])if(s.type==='PIPE_AXIS'&&Number.isFinite(s.length)){const ref=lineOf.get(s.componentId);if(ref)pipeLength.set(ref,(pipeLength.get(ref)||0)+s.length);}
 return {...adapter,pipelines:[...lines].map(([ref,ids])=>({id:'pipeline:'+ref,pipelineRef:ref,name:ref,componentIds:ids,componentCount:ids.length,pipeLength:mm(pipeLength.get(ref)||0),lengthUnit:'MM',derivationMethod:'COMPONENT_PIPELINE_REF'}))};
}

function restraintsOf(c){
 const attrs={...c.rawAttributes,...c.derived?.engineeringAttributes},raw=attrs['ENGINEERING-RESTRAINTS'];
 if(Array.isArray(raw))return {attrs,restraints:raw};
 try{const parsed=raw?JSON.parse(raw):null;return {attrs,restraints:Array.isArray(parsed)?parsed:[]};}catch{return {attrs,restraints:[]};}
}

// A spring with neither a spring rate nor a stiffness cannot be modelled by an
// analysis receiver. It is a missing input, so warn; never invent a value.
export function springStiffnessDiagnostics(adapter){
 const out=[];
 for(const c of adapter.components||[]){
  const {attrs,restraints}=restraintsOf(c),springs=restraints.filter(r=>String(r?.kind||'').toUpperCase()==='SPRING');
  const typedSpring=[attrs.SUBTYPE,attrs.TYPE,c.normalized?.supportKind].some(v=>String(v||'').toUpperCase()==='SPRING');
  if(!springs.length&&!typedSpring)continue;
  if(springs.some(r=>nonEmpty(r.springRateNPerMm)||nonEmpty(r.stiffness)))continue;
  const name=attrs['SUPPORT-NAME']||attrs.NAME||c.name||c.id;
  out.push({severity:'WARNING',code:'SPRING_WITHOUT_STIFFNESS',message:'Support '+name+' is a SPRING with no spring rate or stiffness; enter one before analysis',componentId:c.id,details:{supportName:name}});
 }
 return out;
}

export function publishExchangeSummary(adapter,{preserveSegmentLengths=false}={}){
 const withLengths=publishSegmentLengths(adapter),withLines=publishPipelines(withLengths),springs=springStiffnessDiagnostics(withLines);
 const kept=(withLines.diagnostics||[]).filter(d=>d?.code!=='SPRING_WITHOUT_STIFFNESS');
 return {...withLines,...(preserveSegmentLengths?{segments:adapter.segments}:{}),diagnostics:[...kept,...springs]};
}

export const exchangeWarnings=adapter=>(adapter.diagnostics||[]).filter(d=>d?.code==='SPRING_WITHOUT_STIFFNESS').map(d=>d.message);
