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
export const COMMON_PALETTE=Object.freeze(rows.map(([key,id,callback,arg])=>Object.freeze({key,elementId:VIEWER_UI_IDS[key],id,callback,arg,conversion:key.startsWith('convert')})));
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
 const guide=model?.guides?.find(g=>g.id===component.id),inline=model?.components?.find(c=>c.id===component.id);
 const a=component.attributes||{},route=model?.routes?.find(r=>r.id===a.ROUTE_ID),span=route?.segments?.find(s=>s.id===a.SEGMENT_ID),attachment=route?.engineering?.find(e=>e.id===a.ENGINEERING_ATTACHMENT_ID);
 if(t==='DELETE'&&(guide||inline||span||attachment))return {kind:'shared',operation:'delete'};
 if(guide&&['MOVE','ROTATE','COPY','SCALE','MIRROR','ARRAY','DIST','AREA','MATCHPROP'].includes(t))return {kind:'shared',operation:'guide-'+t.toLowerCase()};
 if(guide?.path?.kind==='LINE'&&['STRETCH','TRIM','EXTEND','BREAK','OFFSET','JOIN','FILLET','CHAMFER'].includes(t)||guide&&(guide.planar||guide.path?.kind==='POLYLINE')&&t==='EXPLODE')return {kind:'shared',operation:'guide-'+t.toLowerCase()};
 if(t==='MOVE'&&(component.type==='SUPPORT'||span))return {kind:'shared',operation:'move'};
 if(span&&!attachment&&['STRETCH','ROTATE','COPY'].includes(t))return {kind:'shared',operation:{STRETCH:'endpoint',ROTATE:'rotate',COPY:'copy'}[t]};
 if(t==='BREAK'&&span&&!attachment)return {kind:'break',routeId:route.id,segmentId:span.id};
 return {kind:'unsupported-source',tool:t};
}
