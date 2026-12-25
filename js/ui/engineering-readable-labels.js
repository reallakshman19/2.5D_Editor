// WT-01 E-34: readable labels for model-tree rows and host-span choices.
// Size, length and end points instead of raw route/segment IDs.
import {isTrayMember} from '../../core/engineering/steel-member.js';
import {nominalSizeLabel} from '../../core/engineering/nominal-size.js';
import {asCornerPoint} from '../../core/engineering/visual-route-corner.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const xyz=p=>'('+[p.x,p.y,p.z].map(v=>Math.round(v)).join(',')+')';
const length=(a,b)=>Math.round(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z));
// Only machine IDs (UUID-like tails) are shortened; tag names stay whole.
const shortId=id=>{const tail=String(id??'').split(':').pop();return /^[0-9a-f]{8}(-[0-9a-f]{4})?/i.test(tail)&&tail.length>12?tail.slice(0,8)+'…':tail;};
const readableName=v=>shortId(v);

export function componentTreeLabel(part){
 const c=asCornerPoint(part),a=c?.attributes||{},g=c?.geometry||{};
 if(c?.type==='SHAPE'||c?.type==='PLACED-OBJECT')return [a.NAME||c.label,g.kind==='WALL'?Math.round(g.lengthMm)+' mm':g.sizeMm?.map((v,i)=>Math.round(v*(g.scale?.[i]??1))).join(' × ')].filter(Boolean).join(' · ');
 const name=a.NAME||a['SUPPORT-NAME']||a['STEEL-MARK']||a['SOURCE-ID']||a.TAG;
 const size=a.SIZE??a.size,parts=[isTrayMember(a)?'CABLE TRAY':c?.type||'PART',...(name?[readableName(name)]:a['STEEL-SECTION']?[]:[shortId(c?.id)])];
 if(size!=null&&size!=='')parts.push(nominalSizeLabel(size));
 if(a['STEEL-SECTION'])parts.push(a['STEEL-SECTION']);
 if(finite(g.ep1)&&finite(g.ep2)){const l=length(g.ep1,g.ep2);if(l>0)parts.push(l+' mm');parts.push(xyz(g.ep1)+'→'+xyz(g.ep2));}
 else if(finite(g.origin)&&c?.type!=='PIPE')parts.push('at '+xyz(g.origin));
 return parts.join(' · ');
}

export function hostSpanLabel(route,segment){
 const nodes=new Map((route?.nodes||[]).map(n=>[n.id,n])),a=nodes.get(segment?.from),b=nodes.get(segment?.to);
 const size=segment?.properties?.size??route?.spec?.size,parts=[(segment?.kind||'PIPE')+' '+(segment?.uxmlSourceId||shortId(segment?.id))];
 if(size!=null&&size!=='')parts.push(nominalSizeLabel(size));
 if(finite(a)&&finite(b))parts.push(length(a,b)+' mm',xyz(a)+'→'+xyz(b));
 return parts.join(' · ');
}
