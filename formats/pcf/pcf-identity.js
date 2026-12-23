// ISOGEN identity for components authored in the editor. A symbol key is only assigned when the
// component type and its end connection are both known; imported components keep their own keys.
const END={BW:'BW',BUTTWELD:'BW',SW:'SW',SOCKET_WELD:'SW',THREADED:'SC',SC:'SC',THD:'SC',FLANGED:'FL',FLANGE:'FL',FL:'FL'};
const VALVES=[[/BUTTERFLY/,'VY'],[/CHECK/,'CK'],[/GATE/,'VT'],[/GLOBE/,'VG'],[/BALL/,'VB']];
const FLANGES={WN:'FLWN',SO:'FLSO',SW:'FLSW',BLIND:'FLBL'};
const OLETS={WELDOLET:'WTBW',SOCKOLET:'SKSW',THREDOLET:'THSC'};
const text=v=>String(v??'').trim().toUpperCase();
function endCode(attrs){
 const known=END[text(attrs.ENDTYPE)];if(known)return known;
 // The pinned /Ftbw/ tables hold ASME B16.9 butt-welding fittings only.
 return /\/Ftbw\//i.test(String(attrs['CATALOGUE-SOURCE']??''))||/B16\.9\b/i.test(String(attrs.STANDARD??''))?'BW':null;
}
function symbolKey(type,attrs){
 const subtype=text(attrs.SUBTYPE),end=endCode(attrs),welded=prefix=>end&&end!=='FL'?prefix+end:null;
 if(type==='BOLT')return 'BOLT';
 if(type==='GASKET')return 'GASK';
 if(type==='BLIND-FLANGE')return 'FLBL';
 if(type==='FLANGE')return FLANGES[subtype]||null;
 if(type==='ELBOW'||type==='BEND')return welded('EL');
 if(type==='TEE')return welded('TE');
 if(type==='CAP')return subtype.includes('PLUG')?null:welded('KA');
 if(type.startsWith('REDUCER')){const eccentric=type==='REDUCER-ECCENTRIC'||subtype.includes('ECC');return eccentric||type==='REDUCER-CONCENTRIC'||subtype.includes('CONC')?welded(eccentric?'RE':'RC'):null;}
 if(type==='VALVE'){const kind=VALVES.find(([re])=>re.test(subtype));return kind&&end?kind[1]+end:null;}
 if(type==='OLET')return OLETS[subtype]||null;
 return undefined; // no symbol key expected
}
// The flat side of an eccentric reducer is the side its centre line moves towards from the
// large to the small end. Model axes are X east, Y north, Z up.
function flatDirection(attrs,type,points,axis){
 if(!type.startsWith('REDUCER')||!axis||!points.a||!points.b)return null;
 const n=Math.hypot(axis.x,axis.y,axis.z),d=['x','y','z'].map(k=>points.b[k]-points.a[k]),u=[axis.x/n,axis.y/n,axis.z/n],along=d.reduce((s,v,i)=>s+v*u[i],0),off=d.map((v,i)=>v-along*u[i]),size=Math.hypot(...off);
 if(!(size>1e-6))return null;
 const i=off.findIndex(v=>Math.abs(Math.abs(v)-size)<=1e-6*size);
 return i<0?null:[['WEST','EAST'],['SOUTH','NORTH'],['DOWN','UP']][i][Number(off[i]>0)];
}
export function authoredPcfIdentity(component,type,points){
 const attrs=component.attributes||{},out={attributes:{},warnings:[],item:null};
 if(!attrs.SKEY){
  const skey=symbolKey(type,attrs);
  if(skey)out.attributes.SKEY=skey;
  else if(skey===null)out.warnings.push(component.id+': SKEY not assigned; component subtype or end connection is not specified');
 }
 const axis=component.derived?.engineeringGeometry?.reducerAxis;
 if(!attrs['FLAT-DIRECTION']&&axis){
  const flat=flatDirection(attrs,type,points,axis);
  if(flat)out.attributes['FLAT-DIRECTION']=flat;else if(type.startsWith('REDUCER'))out.warnings.push(component.id+': eccentric reducer flat side is not along a model axis; FLAT-DIRECTION omitted');
 }
 const code=String(attrs['ITEM-CODE']||attrs['CATALOGUE-RECORD-ID']||'').trim().replace(/\s+/g,'_');
 if(code){
  if(!attrs['ITEM-CODE'])out.attributes['ITEM-CODE']=code;
  out.item=[code,String(attrs['ITEM-DESCRIPTION']||describe(type,attrs))];
 }
 return out;
}
function describe(type,attrs){
 const nominal=v=>v===undefined||v===null||v===''?null:/^\d/.test(String(v))?'DN'+v:String(v);
 const size=[nominal(attrs.SIZE),nominal(attrs.BRANCH_SIZE)].filter(Boolean).join(' x '),rating=attrs.RATING?String(attrs.RATING):null;
 return [type,attrs.SUBTYPE&&text(attrs.SUBTYPE)!==type?attrs.SUBTYPE:null,size,rating&&(/^\d+$/.test(rating)&&['FLANGE','BLIND-FLANGE','GASKET','VALVE','BOLT'].includes(type)?'CL'+rating:rating),attrs.FACING,attrs.SCHEDULE?'SCH '+attrs.SCHEDULE:null,attrs.ENDTYPE,attrs['MATERIAL-GRADE']||attrs.MATERIAL,attrs.STANDARD].filter(Boolean).join(' ');
}
