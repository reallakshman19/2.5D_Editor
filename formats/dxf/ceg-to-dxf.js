import {appendExactEngineeringGuide} from './engineering-guide-writer.js';
/*
 * formats/dxf/ceg-to-dxf.js
 *
 * Serializes a Canonical Edit Graph back to a DXF string.
 * Generated engineering conversion; native CAD Save owns source resources.
 * Component types covered: LINE/PIPE, ARC, BLOCK_COMPONENT,
 * ANNOTATION, PROXY_DXF_ENTITY, and any unknown type.
 */

/**
 * Convert a CEG to a DXF file string.
 *
 * @param {Object} graph Canonical Edit Graph.
 * @returns {string} DXF file contents.
 */
import {networkMapping} from './connected-network-occurrence.js';
import {appendOccurrenceBlock} from './engineering-occurrence-blocks.js';
import {physicalDxfMesh,wantsPhysicalDxfMesh,appendDxfMesh} from './engineering-mesh-export.js';
import {appendNativeArc,appendNativeBend,appendNativeGuide,appendNativeLine,finitePoint} from './ceg-native-entities.js';
import {drawnCorners} from './drawn-corners.js';
import {lineTexts} from './line-texts.js';
import {steelMemberWriter,steelWithoutSolid} from './steel-member-entities.js';
import {hasLineLabel,lineLabelText} from '../../geometry/line-label-placement.js';
import {supportPipeOdMm} from '../../geometry/support-label-placement.js';
import {isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
import {TextWriter} from './writer/entity-writers/text-writer.js';
import {writeEngineeringDrawing} from './writer/engineering-drawing-writer.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
export function cegToDxf(graph,{engineering=false,policy={},warnings=[],metrics=null,occurrenceBlocks=new Map(),writtenOccurrences=[],connectedNetworkBlock=false,asShown=false,routes=[]}={}) {
  policy=normalizeRuntimeSettings(policy);
  const lines = [],blocks=[],corners=drawnCorners(graph,asShown&&!occurrenceBlocks.size,routes),texts=lineTexts(),steelMember=steelMemberWriter(texts);
  if(metrics&&corners.count)metrics.corners=corners.count;

  for (const compId of Object.keys(graph.components)) {
    const comp    = graph.components[compId];
    const anchors = graph.anchors;
    const layer   = String(comp.layerId || '0');
    const warn=message=>warnings.push(comp.id+': '+message);

    const part=corners.part(comp);
    if(!part)continue; // a corner that stays sharp: its two pipes are all there is
    const start=lines.length,block=occurrenceBlocks.get(compId);
    try{
    const solid=wroteMesh(part,layer);
    if(solid&&comp.type!=='STEEL-MEMBER'&&comp.type!=='PIPE')continue;
    switch (comp.type) {
      case 'SHAPE':
      case 'PLACED-OBJECT':
      case 'DERIVED-SOLID': {
        const origin=(comp.anchorIds||[]).map(id=>anchors[id]).find(a=>a?.role==='ORIGIN')?.point;
        if(origin)lines.push('0','POINT','8',layer,'10',fmt(origin.x),'20',fmt(origin.y),'30',fmt(origin.z));
        break;
      }
      case 'LINE':
      case 'PIPE':
      case 'NOZZLE':
      case 'EQUIPMENT-SHELL': {
        const [a1Id, a2Id] = comp.anchorIds || [];
        const a1 = anchors[a1Id]; const a2 = anchors[a2Id];
        if (!a1 || !a2) break;
        const [from,to]=part===comp?[a1.point,a2.point]:[part.geometry.ep1,part.geometry.ep2];
        if(!solid&&!appendNativeLine(lines,from,to,layer))warn('Invalid line coordinates; omitted');
        const label=hasLineLabel(comp,from,to)&&lineLabelText(comp,' ');
        if(label)texts(lines,label,from,to,layer,solid?supportPipeOdMm(comp)/2:0);
        break;
      }
      case 'ARC': {
        if(!appendNativeArc(lines,comp,anchors,layer,warn)){
          const pts=(comp.anchorIds||[]).map(id=>anchors[id]?.point).filter(finitePoint);
          if(!appendNativeGuide(lines,pts,layer)&&metrics)metrics.omitted=(metrics.omitted||0)+1;
        }
        break;
      }
      case 'GUIDE': {
        if(appendExactEngineeringGuide(lines,comp,layer,warn))break;
        const pts=(comp.anchorIds||[]).map(id=>anchors[id]?.point).filter(finitePoint);
        if(!appendNativeGuide(lines,pts,layer,comp.derived?.closed===true)){warn('Guide has insufficient valid points');if(metrics)metrics.omitted=(metrics.omitted||0)+1;}
        else if(!['LINE','POLYLINE','3DPOLYLINE'].includes(String(comp.attributes?.guideType||'').toUpperCase()))warn('Guide exported as 3D control/fit polygon, not an exact spline');
        break;
      }
      case 'CHECK-VALVE':
      case 'CONTROL-VALVE':
      case 'SAFETY-VALVE':
      case 'EQUAL-TEE':
      case 'REDUCING-TEE':
      case 'REDUCER-CONCENTRIC':
      case 'REDUCER-ECCENTRIC':
      case 'CONCENTRIC-REDUCER':
      case 'ECCENTRIC-REDUCER':
      case 'VALVE':
      case 'CAP':
      case 'COUPLING':
      case 'UNION':
      case 'CROSS':
      case 'FILTER':
      case 'INSTRUMENT':
      case 'FLANGE_PAIR':
      case 'EQUIPMENT':
      case 'GASKET':
      case 'OLET':
      case 'LINE_BLANK':
      case 'BLIND-FLANGE':
      case 'FLANGE':
      case 'TEE':
      case 'REDUCER':
      case 'ELBOW':
      case 'BEND':
      case 'SUPPORT': {
        // Engineering conversion uses actual XYZ anchor positions, not
        // fabricated XY circles or unsupported text at the origin.
        const role = name => (comp.anchorIds||[]).map(id=>anchors[id]).find(a=>a?.role===name)?.point;
        const shown=part===comp?{}:part.geometry,a=shown.ep1||role('EP1'),b=shown.ep2||role('EP2'),center=shown.cp||role('CP')||((a&&b)?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2}:null);
        const branch=role('BRANCH_OUT'),origin=role('SUPPORT_ORIGIN')||role('ORIGIN')||center||a||b;
        const line=(p,q)=>lines.push('0','LINE','8',layer,'10',fmt(p.x),'20',fmt(p.y),'30',fmt(p.z),'11',fmt(q.x),'21',fmt(q.y),'31',fmt(q.z));
        const bend=comp.type==='ELBOW'||comp.type==='BEND',open=isVisualRouteCorner(comp),exact=part===comp;
        // Exact, the pipes run on to a corner without an elbow, and it stays the sharp corner that it is.
        if(a&&b&&!(bend&&!(open&&exact)&&appendNativeBend(lines,a,center,b,layer))){if(bend){line(a,center);line(center,b);}else line(a,b);}
        if(open&&!exact)break; // only shown as a bend: the model has no elbow to name here
        if(center&&branch)line(center,branch);
        if(origin){
          lines.push('0','POINT','8',layer,'10',fmt(origin.x),'20',fmt(origin.y),'30',fmt(origin.z));
          const name=comp.attributes?.NAME,text=String(comp.attributes?.['SUPPORT-NAME']||(name===comp.id?'':name)||comp.type).replace(/[\r\n]/g,' ');
          lines.push('0','TEXT','8',layer,'10',fmt(origin.x),'20',fmt(origin.y),'30',fmt(origin.z),'40','10','1',text);
        }
        break;
      }
      case 'STEEL-MEMBER': {
        const [p,q]=(comp.anchorIds||[]).map(id=>anchors[id]?.point);
        if(!finitePoint(p)||!finitePoint(q)||!steelMember(lines,comp,p,q,layer,solid)){warn('Member without two valid ends; omitted');if(metrics)metrics.omitted=(metrics.omitted||0)+1;}
        break;
      }
      case 'BLOCK_COMPONENT': {
        const a=(comp.anchorIds||[]).map(id=>anchors[id]).find(a=>a?.role==='ORIGIN')||anchors[comp.anchorIds?.[0]];
        // CEG does not own a native BLOCK definition or INSERT transform.
        // Keep the actual location, not a dangling INSERT or fabricated shape.
        warn('Block definition/transform not available in CEG; use native CAD Save for block fidelity; retained insertion point');
        if(finitePoint(a?.point))lines.push('0','POINT','8',layer,'10',fmt(a.point.x),'20',fmt(a.point.y),'30',fmt(a.point.z));
        else if(metrics)metrics.omitted=(metrics.omitted||0)+1;
        break;
      }
      case 'ANNOTATION': {
        const [aId] = comp.anchorIds || [];
        const a = anchors[aId];
        if (!a) break;
        const height=Number(comp.attributes?.dxfTextHeight??comp.attributes?.height);
        if(!finitePoint(a.point)||!(height>0&&Number.isFinite(height))){
          warn('Annotation height or position unresolved; retained available insertion point');
          if(finitePoint(a.point))lines.push('0','POINT','8',layer,'10',fmt(a.point.x),'20',fmt(a.point.y),'30',fmt(a.point.z));
          else if(metrics)metrics.omitted=(metrics.omitted||0)+1;
        }else TextWriter.write({layerId:layer,geometry:{insertionPoint:a.point},attributes:{height,text:comp.attributes?.text,rotation:comp.attributes?.dxfTextRotation}},lines);
        break;
      }
      case 'PROXY_DXF_ENTITY':
      default:
        if(metrics)metrics.omitted=(metrics.omitted||0)+1;
        warn('No native DXF representation for '+comp.type+'; use native Save or Save project to retain source');
        break;
    }
    }finally{if(block&&appendOccurrenceBlock(lines,start,blocks,block,layer))writtenOccurrences.push([compId,block]);}
  }
  for(const part of corners.between){
    const layer=String(graph.components[part.metadata.cornerOf]?.layerId||'0'),{ep1,cp,ep2}=part.geometry;
    if(!wroteMesh(part,layer))appendNativeBend(lines,ep1,cp,ep2,layer);
  }
  if(connectedNetworkBlock&&appendOccurrenceBlock(lines,0,blocks,networkMapping[1],'0'))writtenOccurrences.push([...networkMapping]);
  return writeEngineeringDrawing(lines,blocks,warnings);

  function wroteMesh(part,layer){
    if(!wantsPhysicalDxfMesh(part,policy)){
      const geometry=part.geometry||part.derived?.engineeringGeometry;
      if(geometry?.vesselHeads)warnings.push(part.id+': vessel heads omitted in centerline output. Enable DXF pipe wall meshes to include the modeled vessel.');
      if(geometry?.vesselSaddle)warnings.push(part.id+': saddle hardware omitted in centerline output. Enable DXF fitting and support meshes to include the modeled saddle.');
      return false;
    }
    const mesh=physicalDxfMesh(part,graph,policy);
    if(mesh){appendDxfMesh(lines,mesh,layer);if(metrics)metrics.meshes++;if(mesh.warning)warnings.push(part.id+': '+mesh.warning);return true;}
    warnings.push(part.id+': '+(part.type==='STEEL-MEMBER'?steelWithoutSolid(part.attributes):'physical mesh unresolved; retained available centerline or point representation'));
    if(metrics)metrics.unresolved++;
    return false;
  }
}

function fmt(num) { return String(num); }
