import {ArcWriter,CircleWriter} from './writer/entity-writers/circle-arc-writer.js';
import {EllipseWriter,SplineWriter} from './writer/entity-writers/misc-writers.js';
import {appendNativeGuide,appendNativeLine} from './ceg-native-entities.js';
const deg=a=>((a*180/Math.PI)%360+360)%360;
export function appendExactEngineeringGuide(lines,comp,layer){
 const g=comp.derived?.guideConic,p=comp.derived?.guidePlanar,path=comp.derived?.guidePath;
 if(path?.kind==='LINE')return appendNativeLine(lines,path.definition[0],path.definition[1],layer);
 if(path?.kind==='POLYLINE')return appendNativeGuide(lines,path.closed?path.definition.slice(0,-1):path.definition,layer,path.closed);
 if(path?.kind==='SPLINE'&&path.spline){SplineWriter.write({layerId:layer,geometry:path.spline,attributes:{flags:8}},lines);return true;}
 if(g&&['CIRCLE','ARC','ELLIPSE'].includes(g.kind)){
  const geometry={center:g.center,extrusion:g.normal};
  if(g.kind==='ELLIPSE')EllipseWriter.write({layerId:layer,geometry:{...geometry,majorAxis:g.majorAxis,ratio:g.ratio,startParam:g.startAngle,endParam:g.startAngle+g.sweep}},lines);
  else (g.kind==='CIRCLE'?CircleWriter:ArcWriter).write({layerId:layer,geometry:{...geometry,radius:g.radius,startAngle:deg(g.startAngle),endAngle:deg(g.startAngle+g.sweep)}},lines);
  return true;
 }
 if(p&&['RECTANGLE','POLYGON'].includes(p.kind))return appendNativeGuide(lines,p.vertices,layer,true);
 return false;
}
