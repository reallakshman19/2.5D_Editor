// Reads an RVM file and its ATT file for the tests. Written from the file layout alone, without the
// writer's code, so that a mistake there does not cancel out here.
const add=(a,b,s=1)=>a.map((v,k)=>v+s*b[k]),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],size=a=>Math.sqrt(dot(a,a));
const BASE=[[1,0,0],[0,1,0],[0,0,1]];
/** The box around points and circles; a circle is {c, u, v} with u and v as long as its radius. */
function boxAround(items){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const {c,u,v} of items)for(let k=0;k<3;k++){const r=u?Math.hypot(u[k],v[k]):0;min[k]=Math.min(min[k],c[k]-r);max[k]=Math.max(max[k],c[k]+r);}
 return {min,max};
}
/**
 * @returns {{head:string[], model:string[], nodes:{path:string[], name:string, colour:number, origin:number[], solids:Object[]}[]}}
 *  positions in model millimetres. A solid has kind, min, max, volume, closed, `slack` (the most its stored box is off) and
 *  its measures; round ones also `ends`: the middle of each end and the direction out of it.
 */
export function readRvm(buffer){
 const v=new DataView(buffer.buffer?buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength):buffer);let at=0;
 const u=()=>{const n=v.getUint32(at);at+=4;return n;},f=()=>{const n=v.getFloat32(at);at+=4;if(!Number.isFinite(n))throw Error('Not a number at '+(at-4));return n;},floats=n=>Array.from({length:n},f);
 const string=()=>{const bytes=u()*4,text=new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(v.buffer,at,bytes)).replace(/\0+$/,'');at+=bytes;return text;};
 const out={head:[],model:[],nodes:[]},open=[];
 for(;;){
  const start=at;let id='';for(let i=0;i<4;i++){const c=u();if(c<32||c>126)throw Error('Not a chunk at '+(at-4));id+=String.fromCharCode(c);}
  const next=u();if(u()!==1)throw Error('Chunk mark at '+start);const version=u();
  if(id==='HEAD')out.head=Array.from({length:version>1?5:4},string);
  else if(id==='MODL')out.model=[string(),string()];
  else if(id==='CNTB'){const node={name:string(),origin:floats(3),colour:u(),solids:[]};open.push(node);node.path=open.map(n=>n.name);out.nodes.push(node);}
  else if(id==='CNTE'){if(!open.pop())throw Error('A group is closed twice');}
  else if(id==='PRIM'){if(!open.length)throw Error('A shape outside every group');open.at(-1).solids.push(solid(u(),floats(12),floats(6)));}
  else if(id!=='END:')throw Error('Unknown chunk '+id);
  // Every chunk names the place of the next one.
  if(next!==at)throw Error(`${id} at ${start} leads to ${next} instead of ${at}`);
  if(id==='END:'){if(open.length)throw Error('A group stays open');if(at!==v.byteLength)throw Error('Bytes after the end');return out;}
 }
 function solid(code,matrix,stored){
  // The placement turns and moves and nothing else; it gives metres.
  const axes=[0,3,6].map(i=>matrix.slice(i,i+3).map(x=>x*1000)),move=matrix.slice(9).map(x=>x*1000),turn=p=>[0,1,2].map(k=>axes[0][k]*p[0]+axes[1][k]*p[1]+axes[2][k]*p[2]),place=p=>add(turn(p),move);
  if(axes.some(a=>Math.abs(size(a)-1)>1e-5)||Math.abs(dot(cross(axes[0],axes[1]),axes[2])-1)>1e-5)throw Error('The placement stretches or mirrors');
  const made=(kind,items,volume,rest)=>{const own=boxAround(items),slack=Math.max(...[...own.min,...own.max].map((x,i)=>Math.abs(x-stored[i])));return {kind,...boxAround(items.map(({c,u,v})=>u?{c:place(c),u:turn(u),v:turn(v)}:{c:place(c)})),volume,slack,closed:true,...rest};};
  const ring=(c,r,x=BASE[0],y=BASE[1])=>({c,u:x.map(k=>k*r),v:y.map(k=>k*r)}),ends=list=>({ends:list.map(([p,d])=>[place(p),turn(d)])});
  if(code===1){
   const [bx,by,tx,ty,ox,oy,h]=floats(7),corner=(x,y,cx,cy,z)=>[[1,1],[1,-1],[-1,1],[-1,-1]].map(([a,b])=>({c:[cx+a*x/2,cy+b*y/2,z]}));
   return made('pyramid',[...corner(bx,by,-ox/2,-oy/2,-h/2),...corner(tx,ty,ox/2,oy/2,h/2)],h/6*(2*bx*by+bx*ty+tx*by+2*tx*ty),{height:h});
  }
  if(code===4){
   const [bend,radius,angle]=floats(3),steps=Math.ceil(angle*360),out=a=>[Math.cos(a),Math.sin(a),0],middle=a=>out(a).map(k=>k*bend);
   return made('torus',Array.from({length:steps+1},(_,i)=>{const a=angle*i/steps;return ring(middle(a),radius,out(a),BASE[2]);}),Math.PI*radius*radius*bend*angle,{bend,radius,angle,...ends([[middle(0),[0,-1,0]],[middle(angle),[-Math.sin(angle),Math.cos(angle),0]]])});
  }
  if(code===7){
   const [from,to,h,ox,oy,...tilt]=floats(9);if(tilt.some(Boolean))throw Error('A tilted end');
   return made('cone',[ring([-ox/2,-oy/2,-h/2],from),ring([ox/2,oy/2,h/2],to)],Math.PI*h/3*(from*from+from*to+to*to),{from,to,length:h,...ends([[[-ox/2,-oy/2,-h/2],[0,0,-1]],[[ox/2,oy/2,h/2],[0,0,1]]])});
  }
  if(code===8){const [radius,h]=floats(2);return made('cylinder',[ring([0,0,-h/2],radius),ring([0,0,h/2],radius)],Math.PI*radius*radius*h,{radius,length:h,...ends([[[0,0,-h/2],[0,0,-1]],[[0,0,h/2],[0,0,1]]])});}
  if(code===9){const radius=f()/2;return made('sphere',[{c:[-radius,-radius,-radius]},{c:[radius,radius,radius]}],4/3*Math.PI*radius**3,{radius});}
  if(code!==11)throw Error('Unexpected shape '+code);
  const points=[],edges=new Map(),key=p=>p.join();let volume=0,origin=null,holes=0,flat=0,lean=1;const count=u();
  for(let n=count;n>0;n--){
   const loops=Array.from({length:u()},()=>Array.from({length:u()},()=>[floats(3),floats(3)]));holes+=loops.length-1;let area=[0,0,0];origin??=loops[0][0][0];
   for(const loop of loops)for(let i=0;i<loop.length;i++){
    const [p]=loop[i],[q]=loop[(i+1)%loop.length],a=key(p)+'|'+key(q);edges.set(a,(edges.get(a)||0)+1);points.push({c:p});area=add(area,cross(add(p,origin,-1),add(q,origin,-1)),.5);
   }
   // The area of a face, holes taken off, gives its direction; its corners lie in one plane.
   const normal=area.map(x=>x/size(area)),level=dot(add(loops[0][0][0],origin,-1),normal);volume+=dot(area,add(loops[0][0][0],origin,-1))/3;
   for(const loop of loops)for(const [p,d] of loop){flat=Math.max(flat,Math.abs(dot(add(p,origin,-1),normal)-level));if(Math.abs(size(d)-1)>1e-5)throw Error('A normal without length 1');lean=Math.min(lean,dot(d,normal));}
  }
  return made('faces',points,volume,{faces:count,holes,flat,lean,closed:[...edges].every(([e,n])=>edges.get(e.split('|').reverse().join('|'))===n)});
 }
}
/** @returns {Map<string,Object>} the properties of every part, by its path; `header` has the lines about the file */
export function readAtt(text){
 const lines=text.split('\n'),out=new Map(),open=[];if(lines.shift()!=='\uFEFFCADC_Attributes_File v1.0 , start: NEW , end: END , name_end: := , sep: &end&')throw Error('Not an attribute file');
 out.header={};if(lines.shift()!=='NEW Header Information')throw Error('No header');
 for(let line;(line=lines.shift())!=='END';)for(const part of line.split('&end&')){const [key,value]=part.split(':=').map(s=>s.trim());out.header[key]=value;}
 for(const line of lines){
  const s=line.trim();if(!s)continue;if(s.startsWith('NEW ')){open.push(s.slice(4));if(out.has(open.join('/')))throw Error('Twice: '+open.join('/'));out.set(open.join('/'),{});continue;}
  if(s==='END'){if(!open.pop())throw Error('END without NEW');continue;}
  const m=/^([A-Za-z0-9_]+):= (?:'([^']*)'|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?))$/.exec(s);if(!m)throw Error('Cannot read: '+line);const own=out.get(open.join('/'));if(m[1] in own)throw Error('Twice: '+line);own[m[1]]=m[2]??Number(m[3]);
  if(m[1]==='Name'&&own.Name!==open.at(-1).replaceAll("'",'\u2019'))throw Error('Name of '+open.join('/'));
 }
 if(open.length)throw Error('NEW without END');return out;
}
