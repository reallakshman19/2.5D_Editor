import {isRoomPart} from '../../core/engineering/shape-solid.js';
import {resolveEngineeringEditOwner} from '../../editor/engineering-edit-owner.js';
import {VIEWER_UI_IDS} from './viewer-ui-contract.js';
// One logical command ID for every common palette control, independent of viewport.
const rows=[
 ['toolLine','line','onShowHudLineMode',null],
 ['toolPolyline','polyline','onShowHudPolylineMode',null],
 ['toolRectangle','rectangle','onShowHudRectangleMode',null],
 ['toolPolygon','polygon','onShowHudPolygonMode',null],
 ['toolSpline','spline','onShowHudSplineMode',null],
 ['toolCircle','circle','onShowHudCircleMode',null],
 ['toolArc','arc','onShowHudArcMode',null],
 ['toolEllipse','ellipse','onShowHudEllipseMode',null],
 ['toolValve','valve','onShowHudInsertMode','VALVE'],
 ['toolFlange','flange','onShowHudInsertMode','FLANGE'],
 ['toolTee','tee','onShowHudInsertMode','TEE'],
 ['toolSupport','support','onShowHudInsertMode','SUPPORT'],
 ['toolBlock','block','onShowHudBlockMode',null],
 ['toolMove','move','onActivateModifyTool','MOVE'],
 ['toolCopy','copy','onActivateModifyTool','COPY'],
 ['toolArray','array','onActivateModifyTool','ARRAY'],
 ['toolStretch','stretch','onActivateModifyTool','STRETCH'],
 ['toolRotate','rotate','onActivateModifyTool','ROTATE'],
 ['toolScale','scale','onActivateModifyTool','SCALE'],
 ['toolMirror','mirror','onActivateModifyTool','MIRROR'],
 ['toolBreak','break','onActivateModifyTool','BREAK'],
 ['toolJoin','join','onActivateModifyTool','JOIN'],
 ['toolExplode','explode','onActivateModifyTool','EXPLODE'],
 ['toolMatchProp','matchprop','onActivateModifyTool','MATCHPROP'],
 ['toolTrim','trim','onActivateModifyTool','TRIM'],
 ['toolExtend','extend','onActivateModifyTool','EXTEND'],
 ['toolOffset','offset','onActivateModifyTool','OFFSET'],
 ['toolFillet','fillet','onActivateModifyTool','FILLET'],
 ['toolChamfer','chamfer','onActivateModifyTool','CHAMFER'],
 ['toolDelete','delete','onActivateModifyTool','DELETE'],
 ['toolDimLinear','dim-linear','onActivateAnnotateTool','dim_linear'],
 ['toolDimAligned','dim-aligned','onActivateAnnotateTool','dim_aligned'],
 ['toolDimRadius','dim-radius','onActivateAnnotateTool','dim_radius'],
 ['toolMText','mtext','onActivateAnnotateTool','mtext'],
 ['toolLeader','leader','onActivateAnnotateTool','leader'],
 ['toolHatch','hatch','onActivateAnnotateTool','hatch'],
 ['toolDist','dist','onActivateModifyTool','DIST'],
 ['toolArea','area','onActivateModifyTool','AREA'],
 ['convertBend','auto-bend','onAutoBend',null],
 ['convertTee','auto-tee','onAutoTee',null],
 ['convertOcr','ocr','onOcrConvert',null],
];
const commandAliases={spline:['SP'],valve:['V'],tee:['T'],support:['S'],block:['BL','BLOCK'],rotate:['R'],trim:['TR'],offset:['OF'],fillet:['FL']};
export const COMMON_PALETTE=Object.freeze(rows.map(([key,id,callback,arg])=>Object.freeze({key,elementId:VIEWER_UI_IDS[key],id,callback,arg,conversion:key.startsWith('convert'),aliases:Object.freeze(commandAliases[id]||[])})));
const byAlias=new Map(COMMON_PALETTE.flatMap(definition=>definition.aliases.map(alias=>[alias,definition])));
export const paletteCommandFor=command=>byAlias.get(command);
const byId=new Map(COMMON_PALETTE.map(d=>[d.id,d]));
export function dispatchPaletteIntent(id,handlers){
 const d=byId.get(id);if(!d)throw Error('Unknown common palette command '+id);
 const fn=handlers[d.callback];if(typeof fn!=='function')throw Error('No command adapter for '+id);
 return d.arg===null?fn():fn(d.arg);
}
// Engineering operations must resolve the live source, never native controller fallback.
export function engineeringModifyIntent(tool,model,component){
 const t=String(tool).toUpperCase();
 if(!['MOVE','STRETCH','ROTATE','COPY','DELETE','BREAK','SCALE','MIRROR','ARRAY','TRIM','EXTEND','OFFSET','JOIN','EXPLODE','DIST','AREA','FILLET','CHAMFER','MATCHPROP'].includes(t))return {kind:'unimplemented',tool:t};
 if(!component)return {kind:'pick',tool:t};
 const owner=resolveEngineeringEditOwner(model,component),guide=owner?.guide,inline=owner?.inline,route=owner?.route,span=owner?.segment,attachment=owner?.attachment;
 if(inline&&isRoomPart(inline)&&(['MOVE','ROTATE','COPY','SCALE','ARRAY','DELETE'].includes(t)||t==='STRETCH'&&inline.geometry?.kind==='WALL'))return {kind:'shared',operation:t.toLowerCase()};
 if(t==='DELETE'&&(guide||inline||span||attachment))return {kind:'shared',operation:'delete'};
 if(guide&&['MOVE','ROTATE','COPY','SCALE','MIRROR','ARRAY','DIST','AREA','MATCHPROP'].includes(t))return {kind:'shared',operation:'guide-'+t.toLowerCase()};
 if(guide?.path?.kind==='LINE'&&['STRETCH','TRIM','EXTEND','BREAK','OFFSET','JOIN','FILLET','CHAMFER'].includes(t)||guide&&(guide.planar||guide.path?.kind==='POLYLINE')&&t==='EXPLODE')return {kind:'shared',operation:'guide-'+t.toLowerCase()};
 if(t==='MOVE'&&((component.type==='SUPPORT'&&(inline||attachment))||span))return {kind:'shared',operation:'move'};
 if(['span','steel'].includes(owner?.kind)&&['STRETCH','ROTATE','COPY'].includes(t))return {kind:'shared',operation:{STRETCH:'endpoint',ROTATE:'rotate',COPY:'copy'}[t]};
 if(t==='BREAK'&&owner?.kind==='span')return {kind:'break',routeId:route.id,segmentId:span.id};
 return {kind:'unsupported-source',tool:t};
}
