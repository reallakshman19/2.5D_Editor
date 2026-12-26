// Fittings that are kept beside the lines (from an import, or converted at a corner) in a parts change.
// Their ends are tied to the lines by metadata.portRefs. See part-change-geometry.js.
import {withoutDimensions} from './replace-pipe-fitting.js';
import {catalogueOccurrencePayload} from './catalogue-authoring.js';
import {normalizeInlineComponent} from '../../editor/route-engine-utils.js';
import {inheritOccurrenceRating} from './engineering-properties.js';
const EPS=1e-3,off=(a,b)=>!a||!b||Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>EPS,mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
const FIELD={ep1:'ep1',ep2:'ep2',bp:'bp',center:'cp',branchCenter:'cp'},ROLES={ELBOW:['ep1','ep2','center'],TEE:['ep1','ep2','bp']};
/** The fitting as a piece with ports, or null where its ends do not match the line. */
export function componentPiece(c,point){
 const refs=c.metadata?.portRefs||{},need=ROLES[c.type]||(['VALVE','FLANGE','REDUCER','GASKET'].includes(c.type)?['ep1','ep2']:null);
 if(!need||need.some(k=>!refs[k]))return null;
 const roles=[...need,...Object.keys(FIELD).filter(k=>refs[k]&&!need.includes(k))],pts=roles.map(k=>point(refs[k].routeId,refs[k].nodeId));
 if(roles.some((k,i)=>off(pts[i],c.geometry?.[FIELD[k]])))return null;
 return {type:c.type,roles,refs:roles.map(k=>refs[k]),ids:roles.map(k=>refs[k].nodeId),pts,ref:c.type==='ELBOW'?pts[2]:mid(pts[0],pts[1]),strong:c.type==='ELBOW'||c.type==='TEE',record:{id:c.id,type:c.type,payload:c.metadata?.source||{}},rows:[]};
}
const CATALOGUE=/^(SUBTYPE|TYPE|CLASS|RATING|ENGINEERING-RATING-BASIS|SIZE|FACING|ENDTYPE|LENGTH|BRANCH_LENGTH|BRANCH_SIZE|WEIGHT|ANGLE|MATCHKEY|PROVENANCE|DRY-MASS-KG|CATALOGUE-.*|ENGINEERING-WARNING|BRANCH-OD-SOURCE)$/;
/** The same fitting with its new record, at its new ends. */
export function redefineComponent(piece,edit,points,detail,route){
 const c=piece.component,row=edit.row,old=c.metadata?.source||{},where={};piece.roles.forEach((k,i)=>{where[FIELD[k]]=points[i];});
 const centre=where.cp||mid(where.ep1,where.ep2),fields=catalogueOccurrencePayload(row),payload={...withoutDimensions(old),...fields,id:c.id,component:c.type,...(old.routeId?{routeId:old.routeId}:{}),...where,point:centre,origin:centre,provenance:'catalogue'};
 if(c.type==='ELBOW'){const rad=detail.angle*Math.PI/180,radiusMm=detail.tangent/Math.tan(rad/2);Object.assign(payload,{angle:detail.angle,length:detail.tangent,centerToEnd:detail.tangent,radiusMm,arcLengthMm:radiusMm*rad});}
 if(c.type==='TEE')payload.branchLength=row.branchCenterToEnd;
 const next=normalizeInlineComponent(payload,{model:{routes:route?[route]:[]},selection:{}}),kept=Object.fromEntries(Object.entries(c.attributes||{}).filter(([k])=>!CATALOGUE.test(k)));
 const attributes=inheritOccurrenceRating({...next.attributes,...kept},route?.spec);
 return {...c,geometry:{...c.geometry,...next.geometry},attributes,metadata:{...c.metadata,source:payload,warnings:[]}};
}
