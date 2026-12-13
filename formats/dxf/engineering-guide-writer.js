import {ArcWriter,CircleWriter} from './writer/entity-writers/circle-arc-writer.js';
import {EllipseWriter} from './writer/entity-writers/misc-writers.js';
import {appendNativeGuide} from './ceg-native-entities.js';
const deg=a=>((a*180/Math.PI)%360+360)%360;
export function appendExactEngineeringGuide(lines,comp,layer){
 const g=comp.derived?.guideConic,p=comp.derived?.guidePlanar;
 if(g&&['CIRCLE','ARC','ELLIPSE'].includes(g.kind)){
  const geometry={center:g.center,extrusion:g.normal};
  if(g.kind==='ELLIPSE')EllipseWriter.write({layerId:layer,geometry:{...geometry,majorAxis:g.majorAxis,ratio:g.ratio,startParam:g.startAngle,endParam:g.startAngle+g.sweep}},lines);
  else (g.kind==='CIRCLE'?CircleWriter:ArcWriter).write({layerId:layer,geometry:{...geometry,radius:g.radius,startAngle:deg(g.startAngle),endAngle:deg(g.startAngle+g.sweep)}},lines);
  return true;
 }
 if(p&&['RECTANGLE','POLYGON'].includes(p.kind))return appendNativeGuide(lines,p.vertices,layer,true);
 return false;
}
