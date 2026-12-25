// Corners of pipe runs in a DXF drawing for people look as they do in the views: a curve, with the pipes ending
// where it starts. core/engineering/shown-corners.js tells which corners there are. An exact export has the pipes
// of the model as they are, so that its solids keep the volumes of the model.
import {componentToGeometryView} from '../../core/geometry/geometry-view.js';
import {ShownCorners,isBareCorner,isShownCurve} from '../../core/engineering/shown-corners.js';

/**
 * @param {Object} graph Canonical Edit Graph
 * @param {boolean} asShown for people, not exact
 * @param {Object[]} routes runs of the model; the graph does not tell the bend radius given for one
 * @returns {{part:function(Object):?Object, between:Object[], count:number}} part gives the component as it is
 *  drawn: itself, a copy with its own geometry, or null for a corner that stays sharp. between holds the curves
 *  where two pipes meet without a part. count tells how many curves stand for no elbow of known size.
 */
export function drawnCorners(graph,asShown,routes=[]){
 const all=asShown?Object.values(graph.components):[];if(!all.some(c=>['PIPE','ELBOW','BEND'].includes(c.type)))return {part:c=>c,between:[],count:0};
 const radius=new Map(routes.map(r=>[r.id,r.spec?.bendRadiusMm])),views=new Map();
 for(const c of all)if(c.anchorIds?.length)views.set(c.id,{id:c.id,type:c.type,attributes:c.attributes||{},derived:c.derived,geometry:componentToGeometryView(c,graph).geometry,metadata:{source:{bendRadiusMm:radius.get(c.attributes?.ROUTE_ID)}}});
 const corners=new ShownCorners().load([...views.values()]),between=corners.extra(),count=[...views.values()].filter(v=>isShownCurve(corners.shown(v))).length+between.length;
 return {between,count,part(c){const own=views.get(c.id);if(!own)return c;const shown=corners.shown(own);return shown!==own?shown:isBareCorner(own)?null:c;}};
}
