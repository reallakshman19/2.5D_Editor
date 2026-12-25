// What a review program (Navisworks, E3D) gets of a part besides its shape: the discipline it belongs
// to, its place in the tree, a name a person can read, its colour and the properties that matter there.
import {exportName,exportPlace} from './part-names.js';
import {steelSection} from '../../data/catalogue/steel-catalogue.js';
export const DISCIPLINES=Object.freeze(['Piping','Steel','Cable tray','Equipment','Supports','Civil and other']);
// Standard colours of plant programs (formats/rvm/standard-colours.js), so that a review file shows exactly these.
const COLOURS={Piping:'#afe0e5',Steel:'#db9370','Cable tray':'#99cc33',Equipment:'#518c8c',Supports:'#9e9e5e','Civil and other':'#bfbfbf'},FITTING='#4782b5',INSULATION='#edede0';
const NOT_PARTS=new Set(['GUIDE','LINE_GUIDE','SPLINE_GUIDE','MESSAGE-CIRCLE','MESSAGE-SQUARE']);
// Bookkeeping of this app; the project file keeps it.
const INTERNAL=/^(SOURCE|((PREV|NEXT)[_-])?SEGMENT.*|ROUTE.*|ORIENTATION|SKEY|NAME|GROUP|PROVENANCE|RAW.*|.*UUID.*|.*[_-]JSON|ENGINEERING[_-].*|STEEL-CATALOGUE|(CATALOGUE|CATALOG)[_-](SOURCE|VERSION|REVISION|OVERRIDES))$/i;
const UUID=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,text=v=>String(v??'').trim();
const words=v=>text(v).replace(/[-_\s]+/g,' ').toLowerCase(),capital=s=>s.charAt(0).toUpperCase()+s.slice(1);
/** What a review file may write as a round shape instead of faces: straight pipe, bends and reducers. */
export const roundSource=c=>/^(PIPE|ELBOW|BEND)$|REDUCER/.test(c.type)?{type:c.type,geometry:c.geometry,attributes:c.attributes}:null;
export const isReviewPart=c=>Boolean(c)&&!NOT_PARTS.has(c.type)&&c.attributes?.SOURCE!=='glb-reference';

/** The length along the centre line. The `cp` of a bend is where its two directions meet. */
function lengthOf({type,geometry:{ep1:a,cp,ep2:b}}){
 const span=(p,q)=>Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z),straight=span(a,b),leg=cp&&/^(ELBOW|BEND)$/.test(type)?span(a,cp):0,half=leg&&Math.abs(leg-span(cp,b))<leg*1e-3?Math.acos(Math.min(1,straight/2/leg)):0;
 return half>1e-6?leg/Math.tan(half)*2*half:straight;
}
/** 44.99999999999996 is the rest of a calculation; a person reads 45. */
const tidy=v=>typeof v==='number'&&Number.isFinite(v)||/^-?\d+\.\d{9,}$/.test(v)?(n=>typeof v==='number'?n:String(n))(Number(Number(v).toPrecision(10))):v;
function properties(c,discipline){
 const g=c.geometry||{},attributes={TYPE:c.type};
 for(const [key,value] of Object.entries(c.attributes||{})){
  // An attribute file reads a line that starts with END as the end of a part.
  let k=key.trim().replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'');if(/^(END|NEW)/.test(k))k=k==='END_TYPE'?'CONNECTION':'PART_'+k;
  if(!k||INTERNAL.test(key)||k in attributes||!['string','number','boolean'].includes(typeof value)||value===''||String(value).length>200||UUID.test(value)||/^[[{]/.test(value))continue;
  if(k==='PIPELINE_REFERENCE'&&(value==='ROUTE-AUTHORED'||discipline!=='Piping'&&discipline!=='Supports'))continue;
  attributes[k]=tidy(value);
 }
 const at=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)?['x','y','z'].map(k=>Math.round(p[k]*10)/10).join(' '):null,start=at(g.ep1),end=at(g.ep2);
 if(start&&end&&start!==end)Object.assign(attributes,{FROM_MM:start,TO_MM:end,LENGTH_MM:Math.round(lengthOf(c)*10)/10});
 // The weight of the steel list: catalogue weight times the length less the end cut-backs.
 const a=c.attributes||{},section=c.type==='STEEL-MEMBER'&&steelSection(a['STEEL-SECTION']);
 if(section&&attributes.LENGTH_MM)Object.assign(attributes,{WEIGHT_KG_M:section.massKgM,WEIGHT_KG:Math.round(section.massKgM*(attributes.LENGTH_MM-(Number(a['STEEL-CUT-START-MM'])||0)-(Number(a['STEEL-CUT-END-MM'])||0)))/1000});
 return attributes;
}
/**
 * @param {Object[]} components of the whole model, so that parts without a name of their own get a number
 * @param {{namedMaterial?:Function}} options looks up the colour of a named material
 * @returns {{c:Object,review:{discipline:string,groups:string[],name:string,color:string,attributes:Object}}[]}
 */
export function reviewParts(components,{namedMaterial=()=>null}={}){
 const numbers=new Map(),lines=new Map(),next=label=>{const n=(numbers.get(label)||0)+1;numbers.set(label,n);return label+' '+n;};
 // A route without a line number is a line of its own.
 const lineOf=a=>{const line=text(a['PIPELINE-REFERENCE']);if(line&&line!=='ROUTE-AUTHORED')return line;const id=text(a.ROUTE_ID);if(!id)return 'No line';if(!UUID.test(id))return 'Line '+id;if(!lines.has(id))lines.set(id,'Line '+(lines.size+1));return lines.get(id);};
 return components.filter(isReviewPart).map(c=>{
  const place=exportPlace(c),own=DISCIPLINES.includes(place[0])&&place[0]!=='Civil and other',discipline=own?place[0]:'Civil and other',a=c.attributes||{};
  // A name is used once in a file, so the supports of a line do not repeat its bare number.
  const groups=!own?[discipline,...place]:discipline==='Piping'?['Piping',lineOf(a)]:discipline==='Supports'?['Supports','Supports of '+lineOf(a).replace(/^Line (?=\d)/,'line ')]:place;
  let name=exportName(c);
  if(UUID.test(name)){const kind=words(a.SUBTYPE),type=words(c.type),size=Number(a.SIZE??a.BORE??c.geometry?.bore);name=next(c.type==='STEEL-MEMBER'?text(a['STEEL-SECTION'])||'Steel member':capital([kind&&!type.includes(kind)&&/^[a-z ]{3,}$/.test(kind)?kind:'',type].filter(Boolean).join(' '))+(discipline==='Piping'&&size>0?' DN'+Math.round(size):''));}
  const material=['SHAPE','PLACED-OBJECT','STEEL-MEMBER'].includes(c.type)&&namedMaterial(a.MATERIAL);
  return {c,review:{discipline,groups,name,color:material?material.color:discipline==='Piping'&&c.type!=='PIPE'?FITTING:COLOURS[discipline],attributes:properties(c,discipline)}};
 });
}
export function reviewInsulation({c,review}){return {discipline:'Piping',groups:['Piping','Insulation'],name:'Insulation of '+review.name,color:INSULATION,attributes:{TYPE:'INSULATION',INSULATION_THICKNESS:c.attributes?.['INSULATION-THICKNESS']??''}};}
