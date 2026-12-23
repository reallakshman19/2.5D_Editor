// Steel members as IFC4 (ISO 16739-1:2018), written as a STEP text file. Millimetres, Z up, the model's own coordinates.
// Each member carries its catalogue profile, a solid cut to length, its axis between the joints, grade,
// weight and source identity. A member's IFC ID follows from its own ID, so it stays the same in every export.
import {readSteelMember,steelBody,steelFrame} from '../../core/engineering/steel-member.js';
import {insertionOffset,outlineProperties,steelOutline} from '../../core/engineering/steel-section-outline.js';
import {isPlumb,isLevel} from '../../core/engineering/steel-joints.js';
import {ifcGuid} from './ifc-guid.js';
export const IFC_MIME='application/x-step';
const ref=n=>'#'+n,enm=v=>'.'+v+'.',list=rows=>'('+rows.join(',')+')';
/** STEP real: always a decimal point, no float noise. */
export function real(v){const n=Math.round(v*1e9)/1e9||0,s=String(n);return /e/.test(s)?s.replace(/^(-?\d+)(\.\d+)?e([+-]?\d+)$/,(_,i,f,x)=>i+(f||'.')+'E'+x.replace('+','')):s.includes('.')?s:s+'.';}
/** STEP string: quotes and backslashes doubled, anything outside plain ASCII as UTF-16. */
export function text(v){
 if(v===null||v===undefined||v==='')return '$';let out='',wide='';
 const flush=()=>{if(wide){out+='\\X2\\'+wide+'\\X0\\';wide='';}};
 for(let i=0;i<String(v).length;i++){const c=String(v).charCodeAt(i);if(c<32||c>126)wide+=c.toString(16).toUpperCase().padStart(4,'0');else{flush();out+=c===39?"''":c===92?'\\\\':String.fromCharCode(c);}}
 flush();return "'"+out+"'";
}
// The IFC profile is seen from the end of the member, ours from the start, so X changes sign. IFC puts a channel web and
// an angle heel on the low side; a half turn (channel) or quarter turn (angle) puts them where our outline has them.
const PROFILES={
 I:(s,at,name)=>'IFCISHAPEPROFILEDEF('+[enm('AREA'),name,at,real(s.B),real(s.D),real(s.t),real(s.T),s.root?real(s.root):'$','$','$'],
 CHANNEL:(s,at,name)=>'IFCUSHAPEPROFILEDEF('+[enm('AREA'),name,at,real(s.D),real(s.B),real(s.t),real(s.T),s.root?real(s.root):'$','$','$'],
 ANGLE:(s,at,name)=>'IFCLSHAPEPROFILEDEF('+[enm('AREA'),name,at,real(s.D),real(s.B),real(s.t),s.root?real(s.root):'$',s.toe?real(s.toe):'$','$'],
 BOX:(s,at,name)=>'IFCRECTANGLEHOLLOWPROFILEDEF('+[enm('AREA'),name,at,real(s.B),real(s.D),real(s.t),real(s.t),real(1.5*s.t)],
 TUBE:(s,at,name)=>'IFCCIRCLEHOLLOWPROFILEDEF('+[enm('AREA'),name,at,real(s.D/2),real(s.t)],
};
const TURN={CHANNEL:[-1,0],ANGLE:[0,1]};
// Left and right cardinal points are read differently by different programs, so they are given in the property set only.
const CARDINAL={'BOTTOM-CENTRE':2,'MIDDLE-CENTRE':5,'TOP-CENTRE':8,CENTROID:10};
const CLASSES={COLUMN:['IFCCOLUMN','IFCCOLUMNTYPE','COLUMN','Pset_ColumnCommon','Qto_ColumnBaseQuantities'],BEAM:['IFCBEAM','IFCBEAMTYPE','BEAM','Pset_BeamCommon','Qto_BeamBaseQuantities'],MEMBER:['IFCMEMBER','IFCMEMBERTYPE','MEMBER','Pset_MemberCommon','Qto_MemberBaseQuantities']};

/** @param members [{id,attributes,start,end}] as given by steelExportMembers(); projectId names the project, site and building */
export function exportSteelIfc(members,{name='Steel model',now=new Date(),projectId='steel-model'}={}){
 if(!members.length)throw Error('There are no steel members to export');
 const rows=[],cache=new Map(),add=line=>rows.push(line),once=(key,make)=>{let n=cache.get(key);if(n===undefined)cache.set(key,n=make());return n;};
 const point=(...v)=>{const t='IFCCARTESIANPOINT('+list(v.map(real))+')';return once(t,()=>add(t));},direction=(...v)=>{const t='IFCDIRECTION('+list(v.map(real))+')';return once(t,()=>add(t));};
 const placed3=(o,z,x)=>add('IFCAXIS2PLACEMENT3D('+[ref(o),z?ref(z):'$',x?ref(x):'$']+')'),guid=(...key)=>"'"+ifcGuid(JSON.stringify([projectId,...key]))+"'",own=(...key)=>"'"+ifcGuid(JSON.stringify(key))+"'";
 const unit=(kind,prefix,unitName)=>add('IFCSIUNIT('+['*',enm(kind),prefix?enm(prefix):'$',enm(unitName)]+')');
 const units=add('IFCUNITASSIGNMENT('+list([unit('LENGTHUNIT','MILLI','METRE'),unit('AREAUNIT','','SQUARE_METRE'),unit('VOLUMEUNIT','','CUBIC_METRE'),unit('PLANEANGLEUNIT','','RADIAN'),unit('MASSUNIT','KILO','GRAM')].map(ref))+')');
 const world=placed3(point(0,0,0)),context=add('IFCGEOMETRICREPRESENTATIONCONTEXT('+['$',text('Model'),3,real(1e-3),ref(world),'$']+')');
 const sub=(id,view)=>add('IFCGEOMETRICREPRESENTATIONSUBCONTEXT('+[text(id),text('Model'),'*','*','*','*',ref(context),'$',enm(view),'$']+')'),axisContext=sub('Axis','GRAPH_VIEW'),bodyContext=sub('Body','MODEL_VIEW');
 const project=add('IFCPROJECT('+[guid('project'),'$',text(name),'$','$','$','$',list([ref(context)]),ref(units)]+')');
 const place=parent=>add('IFCLOCALPLACEMENT('+[parent?ref(parent):'$',ref(world)]+')'),sitePlace=place(),site=add('IFCSITE('+[guid('site'),'$',text('Site'),'$','$',ref(sitePlace),'$','$',enm('ELEMENT'),'$','$','$','$','$']+')');
 const buildingPlace=place(sitePlace),building=add('IFCBUILDING('+[guid('building'),'$',text(name),'$','$',ref(buildingPlace),'$','$',enm('ELEMENT'),'$','$','$']+')');
 add('IFCRELAGGREGATES('+[guid('project-site'),'$','$','$',ref(project),list([ref(site)])]+')');add('IFCRELAGGREGATES('+[guid('site-building'),'$','$','$',ref(site),list([ref(building)])]+')');
 const single=(k,v)=>add('IFCPROPERTYSINGLEVALUE('+[text(k),'$',v,'$']+')'),label=v=>'IFCLABEL('+text(v)+')',mm=v=>'IFCLENGTHMEASURE('+real(v)+')';
 const elements=[],byType=new Map(),byMaterial=new Map(),warnings=[],bare=[],taken=new Set();
 const push=(map,key,value)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(value);};
 for(const {id,attributes,start,end} of members){
  if(taken.has(id))throw Error('Two steel members have the same ID: '+id);taken.add(id);
  const m=readSteelMember(attributes),kind=isPlumb(start,end)?'COLUMN':isLevel(start,end)?'BEAM':'MEMBER',[entity,typeEntity,predefined,common,quantities]=CLASSES[kind],frame=steelFrame(start,end,m.rollDeg??0);
  if(!frame)throw Error('The two ends of steel member '+(m.mark||id)+' are the same point');
  const v=(p,s=1)=>direction(p.x*s,p.y*s,p.z*s),placement=add('IFCLOCALPLACEMENT('+[ref(buildingPlace),ref(placed3(point(start.x,start.y,start.z),v(frame.axis),v(frame.right,-1)))]+')');
  const shapes=[add('IFCSHAPEREPRESENTATION('+[ref(axisContext),text('Axis'),text('Curve3D'),list([ref(add('IFCPOLYLINE('+list([ref(point(0,0,0)),ref(point(0,0,frame.length))])+')'))])]+')')];
  const body=m.problems.length?null:steelBody(start,end,m),title=m.mark||m.sectionId||'Steel member';let type=null;
  if(body){
   const s=m.section,[ax,ay]=insertionOffset(steelOutline(s),m.insertionPoint),[x0,y0,x1,y1]=outlineProperties(steelOutline(s)).bounds,offset=[ax-(x0+x1)/2,(y0+y1)/2-ay],turn=TURN[s.shape];
   const profile=(x,y)=>once('profile|'+s.id+'|'+real(x)+'|'+real(y),()=>add(PROFILES[s.shape](s,Math.abs(x)+Math.abs(y)>1e-9||turn?ref(add('IFCAXIS2PLACEMENT2D('+[ref(point(x,y)),turn?ref(direction(...turn)):'$']+')')):'$',text(s.id))+')'));
   const solid=add('IFCEXTRUDEDAREASOLID('+[ref(profile(...offset)),ref(placed3(point(0,0,m.cutStartMm))),ref(direction(0,0,1)),real(body.lengthMm)]+')');
   shapes.push(add('IFCSHAPEREPRESENTATION('+[ref(bodyContext),text('Body'),text('SweptSolid'),list([ref(solid)])]+')'));
   type=once('type|'+JSON.stringify([kind,s.id,m.grade]),()=>{
    const material=once('material|'+m.grade,()=>add('IFCMATERIAL('+[text(m.grade||'Steel, grade not given'),'$',text('steel')]+')')),set=once('set|'+JSON.stringify([s.id,m.grade]),()=>add('IFCMATERIALPROFILESET('+[text(s.id),'$',list([ref(add('IFCMATERIALPROFILE('+[text(s.id),'$',ref(material),ref(profile(0,0)),'$','$']+')'))]),'$']+')'));
    const t=add(typeEntity+'('+[guid('type',kind,s.id,m.grade),'$',text(s.id+(m.grade?' '+m.grade:'')),'$','$','$','$','$','$',enm(predefined)]+')');
    push(byMaterial,set,t);return {id:t,set};
   });
  }else{bare.push(title);}
  const shape=add('IFCPRODUCTDEFINITIONSHAPE('+['$','$',list(shapes.map(ref))]+')'),element=add(entity+'('+[own('member',id),'$',text(title),text(m.mark?m.sectionId:null),text(m.sectionId),ref(placement),ref(shape),text(m.mark),enm(predefined)]+')');elements.push(element);
  if(type){push(byType,type.id,element);const at=CARDINAL[m.insertionPoint];push(byMaterial,once('usage|'+type.set+'|'+at,()=>add('IFCMATERIALPROFILESETUSAGE('+[ref(type.set),at??'$','$']+')')),element);}
  const define=(key,set)=>add('IFCRELDEFINESBYPROPERTIES('+[own('rel',key,id),'$','$','$',list([ref(element)]),ref(set)]+')');
  if(m.sectionId)define('common',add('IFCPROPERTYSET('+[own('common',id),'$',text(common),'$',list([ref(single('Reference','IFCIDENTIFIER('+text(m.sectionId)+')'))])]+')'));
  define('data',add('IFCPROPERTYSET('+[own('data',id),'$',text('SteelMember'),'$',list([['Mark',m.mark&&label(m.mark)],['Section',m.sectionId&&label(m.sectionId)],['Grade',m.grade&&label(m.grade)],['Catalogue',m.catalogue&&label(m.catalogue)],['Line',attributes['PIPELINE-REFERENCE']&&label(attributes['PIPELINE-REFERENCE'])],
   ['Roll','IFCREAL('+real(m.rollDeg??0)+')'],['InsertionPoint',label(m.insertionPoint)],['LengthBetweenEnds',mm(frame.length)],['CutBackAtStart',mm(m.cutStartMm)],['CutBackAtEnd',mm(m.cutEndMm)],...(m.section?[['WeightPerMetre','IFCREAL('+real(m.section.massKgM)+')'],['ShapeNote',m.section.note&&label(m.section.note)]]:[]),['SourceId',label(id)]].filter(([,v])=>v).map(([k,v])=>ref(single(k,v))))]+')'));
  if(body)define('quantity',add('IFCELEMENTQUANTITY('+[own('quantity',id),'$',text(quantities),'$','$',list([add('IFCQUANTITYLENGTH('+[text('Length'),'$','$',real(body.lengthMm),'$']+')'),add('IFCQUANTITYAREA('+[text('CrossSectionArea'),'$','$',real(m.section.areaMm2/1e6),'$']+')'),add('IFCQUANTITYWEIGHT('+[text('NetWeight'),text('Catalogue kg/m times cut length'),'$',real(m.section.massKgM*body.lengthMm/1000),'$']+')')].map(ref))]+')'));
 }
 add('IFCRELCONTAINEDINSPATIALSTRUCTURE('+[guid('contained'),'$','$','$',list(elements.map(ref)),ref(building)]+')');
 let n=0;for(const [type,all] of byType)add('IFCRELDEFINESBYTYPE('+[guid('by-type',n++),'$','$','$',list(all.map(ref)),ref(type)]+')');
 for(const [material,all] of byMaterial)add('IFCRELASSOCIATESMATERIAL('+[guid('by-material',n++),'$','$','$',list(all.map(ref)),ref(material)]+')');
 if(bare.length)warnings.push(bare.length+' member'+(bare.length===1?' has':'s have')+' no catalogue shape and '+(bare.length===1?'is':'are')+' written as a line only: '+bare.slice(0,5).join(', ')+(bare.length>5?' and '+(bare.length-5)+' more':''));
 const head=['ISO-10303-21;','HEADER;',"FILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');",'FILE_NAME('+[text(name+'.ifc'),"'"+now.toISOString().slice(0,19)+"'","('')","('')","''","'GLB-PCF 2.5 Editor'","''"]+');',"FILE_SCHEMA(('IFC4'));",'ENDSEC;','DATA;'];
 return {text:[...head,...rows.map((r,i)=>'#'+(i+1)+'='+r+';'),'ENDSEC;','END-ISO-10303-21;',''].join('\n'),count:members.length,warnings};
}
