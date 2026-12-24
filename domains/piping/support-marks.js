// The support overlay: how each support holds its pipe. Arrows for rests, guides, stops and anchors, a coil
// for springs, a sign where the direction is not known. The shapes are the ones the screen draws.
import {RESTRAINT_NUMERIC_FIELDS} from '../../core/engineering/support-restraints.js';
import {compileEditorSupport} from './graphic-mapping.js';

const KINDS={
 REST:['Rest','#edc933'],HOLDDOWN:['Hold-down','#ed1189'],GUIDE:['Guide','#00bfcc'],LINE_STOP:['Line stop','#ffa500'],LIMIT_STOP:['Limit stop','#ffa500'],ANCHOR:['Anchor','#ffa500'],
 AXIS_RESTRAINT_SIGNED:['One-way restraint','#ffa500'],AXIS_RESTRAINT_BILATERAL:['Two-way restraint','#ffa500'],SPRING_CAN:['Spring','#ed82ed'],SPRING_HANGER:['Hanger','#ed82ed'],NO_RESTRAINTS:['No restraint','#a8a8a8'],
},OPEN=['Undefined restraint','#f97f70'];
const WAYS={AXIAL:'Along the pipe',LATERAL_2:'Across the pipe, second direction',LATERAL:'Across the pipe'};
const NOTES={HOST_UNRESOLVED:'The pipe it holds is not known',DIRECTION_UNRESOLVED:'Direction not known',UNRESOLVED_SIGN:'Direction not known',WARNING_INCOMPLETE:'Spring rate not given',UNKNOWN:'Kind of support not known'};
const NAMES={gap:'GAP_MM',stiffness:'STIFFNESS_N_PER_MM',load:'LOAD_N'},property=key=>NAMES[key]||key.replace(/([a-z])([A-Z])/g,'$1_$2').replace(/([A-Z])([A-Z][a-z])/g,'$1_$2').toUpperCase();

/** @param {Object} support a component of type SUPPORT @returns {Object[]} one mark for each restraint */
export default function supportMarks(support){
 const rows=Array.isArray(support.metadata?.restraints)?support.metadata.restraints:[];
 // A review file shows the insulation, so the marks stand on its outside.
 const coverMm=Math.max(0,Number(support.attributes?.['INSULATION-THICKNESS'])||0);
 return compileEditorSupport(support,{coverMm}).map((drawn,i)=>{
  const row=rows[i]||{},[kind,color]=KINDS[drawn.family]||OPEN,attributes={RESTRAINT:kind};
  if(row.direction)Object.assign(attributes,{DIRECTION:row.direction==='CUSTOM'&&row.vector?[row.vector.x,row.vector.y,row.vector.z].map(v=>Math.round(v*1000)/1000).join(' '):String(row.direction).replace(/^(AXIAL|LATERAL_2|LATERAL)/,w=>WAYS[w]),ACTION:row.unilateral?'One way':'Both ways'});
  for(const [key] of RESTRAINT_NUMERIC_FIELDS)if(Number.isFinite(row[key]))attributes[property(key)]=row[key];
  if(NOTES[drawn.resolutionState])attributes.NOTE=NOTES[drawn.resolutionState];
  return {kind,color,attributes,primitives:drawn.primitives};
 });
}
