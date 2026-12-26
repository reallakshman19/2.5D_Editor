import {nativeGuideStyle} from '../../geometry/engineering-guide-style.js';
import {MtextWriter,TextWriter} from './writer/entity-writers/text-writer.js';
import {HatchWriter} from './writer/entity-writers/misc-writers.js';
import {ArcWriter,CircleWriter} from './writer/entity-writers/circle-arc-writer.js';
import {EllipseWriter,SplineWriter} from './writer/entity-writers/misc-writers.js';
import {appendNativeGuide,appendNativeLine} from './ceg-native-entities.js';
import {guideConicNativeGeometry} from '../../geometry/engineering-conic-guide.js';
export function appendExactEngineeringGuide(lines,comp,layer,warn=()=>{}){
 const style=nativeGuideStyle(comp.attributes),ann=comp.derived?.guideAnnotation;
 if(ann){if(ann.kind==='HATCH'){HatchWriter.write({layerId:layer,style,geometry:{elevation:ann.boundary[0].z,boundaries:[{kind:'polyline',closed:true,points:ann.boundary}]},attributes:{isSolid:true,patternName:'SOLID',associative:false}},lines);return true;}
  for(const [a,b] of ann.segments)appendNativeLine(lines,a,b,layer,style);
  (ann.kind==='MTEXT'||ann.kind==='LEADER'?MtextWriter:TextWriter).write({layerId:layer,style,geometry:{insertionPoint:ann.labelPoint},attributes:{height:ann.height,text:ann.text}},lines);
  if(ann.kind==='DIM_ASSOCIATIVE')warn('Measured dimension exported as editable line and text. Use the native project to retain live references.');
  else if(ann.kind.startsWith('DIM_')||ann.kind==='LEADER')warn('Annotation exported as explicit editable line and text geometry. UXML and project files carry its typed definition.');
  return true;}
 const g=comp.derived?.guideConic,p=comp.derived?.guidePlanar,path=comp.derived?.guidePath;
 if(path?.kind==='LINE')return appendNativeLine(lines,path.definition[0],path.definition[1],layer,style);
 if(path?.kind==='POLYLINE')return appendNativeGuide(lines,path.closed?path.definition.slice(0,-1):path.definition,layer,path.closed,style);
 if(path?.kind==='SPLINE'&&path.spline){SplineWriter.write({layerId:layer,style,geometry:path.spline,attributes:{flags:0}},lines);return true;}
 if(g&&['CIRCLE','ARC','ELLIPSE'].includes(g.kind)){
  const geometry=guideConicNativeGeometry(g);
  (g.kind==='ELLIPSE'?EllipseWriter:g.kind==='CIRCLE'?CircleWriter:ArcWriter).write({layerId:layer,style,geometry},lines);
  return true;
 }
 if(p&&['RECTANGLE','POLYGON'].includes(p.kind))return appendNativeGuide(lines,p.vertices,layer,true,style);
 return false;
}
