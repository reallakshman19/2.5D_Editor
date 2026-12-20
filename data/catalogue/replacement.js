import {isButtWeld} from '../../core/engineering/valve-end.js';
import {physicalGeometryFields} from '../../core/engineering/physical-dimensions.js';
import {contextCompatibility} from './discovery.js';
const types=new Set(['VALVE','FLANGE','TEE','REDUCER']);
export function catalogueReplacement(row,target){
 if(row?.usage==='LAYOUT_ONLY'||row?.placementHold)return null;
 if(!types.has(row?.component)||!types.has(target?.type)||!target.attributes?.ENGINEERING_ATTACHMENT_ID)return null;
 const compatibility=contextCompatibility(row,target.attributes);
 const fields={...physicalGeometryFields(row),subtype:row.subtype,size:row.size,rating:row.rating,schedule:row.schedule,smallSchedule:row.smallSchedule,catalogueFieldSources:row.fieldSources,catalogueOverrides:row.catalogueOverrides,materialGrade:row.fieldSources?.materialGrade?row.materialGrade:undefined,endType:row.endType,facing:row.facing,branchSize:row.branchSize,angle:row.angle,length:row.length,branchLength:row.branchCenterToEnd,weight:row.weight,standard:row.standard,datasetVersion:row.datasetVersion,revision:row.revision,catalogueRecordId:row.id,catalogueSource:row.source,catalogueNominalNps:row.nominalNps,catalogueNominalDn:row.size,provenance:'pipe-component-data'};
 // Source values are nominal. The existing physical ports remain authoritative.
 for(const key of Object.keys(fields))if(fields[key]==null||fields[key]==='')delete fields[key];
 return {payload:{routeId:target.attributes.ROUTE_ID,id:target.attributes.ENGINEERING_ATTACHMENT_ID,component:row.component,fields,retainDimensions:false},compatibility};
}

// No catalogue identity, weight or class is written into a disposable preview command.
export function gateLayoutComparison(row,target,placementMode){
 const a=target?.attributes||{},size=String(a.SIZE??'').toUpperCase().replace(/\s/g,'');
 if(row?.usage!=='LAYOUT_ONLY'||row.component!=='VALVE'||row.subtype!=='GATE'||!/^\d+$/.test(row.rating)||!isButtWeld(row.endType)||!(row.length>0)||
    target?.type!=='VALVE'||a.SUBTYPE!=='GATE'||!isButtWeld(a.ENDTYPE??a['END-TYPE'])||!(size===row.size||size==='DN'+row.size||size==='NPS'+row.nominalNps)||
    !a.ROUTE_ID||!a.ENGINEERING_ATTACHMENT_ID||!['keep','centre'].includes(placementMode))return null;
 const classOnModel=String(a.RATING??'').trim().replace(/^CL\s*/i,'').replace(/#$/,'');
 if(classOnModel&&classOnModel!==row.rating)return null;
 return {routeId:a.ROUTE_ID,id:a.ENGINEERING_ATTACHMENT_ID,component:'VALVE',fields:{length:row.length,faceToFaceMm:row.length},retainDimensions:true,placementMode,layoutPreviewOnly:true};
}
