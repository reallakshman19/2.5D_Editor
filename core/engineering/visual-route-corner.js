// A sharp centreline junction may keep a schematic corner for SIF/advisory
// readers, but it is not a physical elbow with two fabrication ports.
export function isVisualRouteCorner(component){
 const a=component?.attributes||{};
 return component?.type==='ELBOW'&&(component.derived?.engineeringGeometryStatus==='VISUAL_CORNER_ONLY'||
  a['ENGINEERING-BEND-BASIS']==='VISUAL_CORNER_ONLY'||
  (a.SOURCE==='route-engine'&&!!a.PREV_SEGMENT_ID&&!!a.NEXT_SEGMENT_ID&&!a.ENGINEERING_ATTACHMENT_ID&&a['ENGINEERING-BEND-BASIS']!=='EXPLICIT_ROUTE_RADIUS'));
}
