export const CORNER_WITHOUT_FITTING='CORNER WITHOUT ELBOW';
export const NO_ELBOW_TO_DELETE='There is no elbow here yet to delete. To remove a pipe, select the pipe.';
// A sharp centreline junction may keep a schematic corner for SIF/advisory
// readers, but it is not a physical elbow with two fabrication ports.
export function isVisualRouteCorner(component){
 const a=component?.attributes||{};
 return component?.type==='ELBOW'&&(component.derived?.engineeringGeometryStatus==='VISUAL_CORNER_ONLY'||
  a['ENGINEERING-BEND-BASIS']==='VISUAL_CORNER_ONLY'||
  (a.SOURCE==='route-engine'&&!!a.PREV_SEGMENT_ID&&!!a.NEXT_SEGMENT_ID&&!a.ENGINEERING_ATTACHMENT_ID&&a['ENGINEERING-BEND-BASIS']!=='EXPLICIT_ROUTE_RADIUS'));
}
/** Such a corner as panels and lists tell it: a place with a size. It has no ends and no length of its own. */
export const asCornerPoint=c=>isVisualRouteCorner(c)?{...c,type:CORNER_WITHOUT_FITTING,label:'The views show a bend here. The model has no elbow yet.',geometry:{origin:c.geometry?.cp,cp:c.geometry?.cp,bore:c.geometry?.bore}}:c;
