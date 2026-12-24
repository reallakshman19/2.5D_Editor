// Reads an RVM file and its ATT file for the tests. Written from the file layout alone, without the
// writer's code, so that a mistake there does not cancel out here.
/** @returns {{head:string[],model:string[],nodes:{path:string[],name:string,material:number,origin:number[],solids:Object[]}[],colours:Map<number,string>}} positions in model millimetres */
export function readRvm(buffer){
 const v=new DataView(buffer.buffer?buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength):buffer);let at=0;
 const u=()=>{const n=v.getUint32(at);at+=4;return n;},f=()=>{const n=v.getFloat32(at);at+=4;return n;},floats=n=>Array.from({length:n},f);
 const string=()=>{const size=u()*4,bytes=new Uint8Array(v.buffer,at,size);at+=size;return new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\0+$/,'');};
 const chunk=()=>{let id='';for(let i=0;i<4;i++){const c=u();if(c<32||c>126)throw Error('Not a chunk at '+(at-4));id+=String.fromCharCode(c);}return {id,next:u(),mark:u()};};
 const out={head:[],model:[],nodes:[],colours:new Map()},open=[];
 for(;;){
  const start=at,c=chunk();if(c.next&&c.next<=start)throw Error('Chunk order at '+start);
  if(c.id==='HEAD'){u();out.head=Array.from({length:5},string);}
  else if(c.id==='MODL'){u();out.model=[string(),string()];}
  else if(c.id==='CNTB'){u();const node={name:string(),origin:floats(3),material:u(),solids:[]};open.push(node);node.path=open.map(n=>n.name);out.nodes.push(node);}
  else if(c.id==='CNTE'){u();if(!open.pop())throw Error('A group is closed twice');}
  else if(c.id==='COLR'){u();const id=u();out.colours.set(id,'#'+(u()>>>8).toString(16).padStart(6,'0'));}
  else if(c.id==='PRIM'){u();open.at(-1).solids.push(solid(u(),floats(12),floats(6)));}
  else if(c.id==='END:'){u();if(open.length)throw Error('A group stays open');if(at!==v.byteLength)throw Error('Bytes after the end');return out;}
  else throw Error('Unknown chunk '+c.id);
 }
 function solid(code,m,box){
  // Local millimetres to model millimetres; the matrix gives metres.
  const place=p=>[0,1,2].map(k=>(m[k]*p[0]+m[3+k]*p[1]+m[6+k]*p[2]+m[9+k])*1000);
  if(code===8){
   const radius=f(),length=f(),axis=[m[6],m[7],m[8]].map(x=>x*1000),centre=[m[9],m[10],m[11]].map(x=>x*1000),half=axis.map(a=>Math.abs(a)*length/2+radius*Math.sqrt(Math.max(0,1-a*a)));
   return {kind:'cylinder',radius,length,box,min:centre.map((c,i)=>c-half[i]),max:centre.map((c,i)=>c+half[i]),volume:Math.PI*radius*radius*length};
  }
  if(code!==11)throw Error('Unexpected primitive '+code);
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];let volume=0,edges=new Map(),origin=null;const key=p=>p.join();
  for(let n=u();n>0;n--){
   if(u()!==1)throw Error('A facet with a hole');const count=u(),p=[];
   for(let i=0;i<count;i++){const q=floats(3);floats(3);p.push(q);const w=place(q);for(let k=0;k<3;k++){min[k]=Math.min(min[k],w[k]);max[k]=Math.max(max[k],w[k]);}}
   origin??=p[0];const rel=p.map(q=>q.map((x,k)=>x-origin[k]));
   for(let i=1;i+1<count;i++){const [a,b,c]=[rel[0],rel[i],rel[i+1]];volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;}
   for(let i=0;i<count;i++){const a=key(p[i]),b=key(p[(i+1)%count]);edges.set(a+'|'+b,(edges.get(a+'|'+b)||0)+1);}
  }
  const closed=[...edges].every(([e,n])=>edges.get(e.split('|').reverse().join('|'))===n);
  return {kind:'facets',closed,box,min,max,volume};
 }
}
/** @returns {Map<string,Object>} the properties of every part, by its path */
export function readAtt(text){
 const out=new Map(),open=[];
 for(const line of text.split(/\r?\n/).slice(1)){
  const s=line.trim();if(!s)continue;if(s.startsWith('NEW ')){open.push(s.slice(4));out.set(open.join('/'),{});continue;}
  if(s==='END'){if(!open.pop())throw Error('END without NEW');continue;}
  const m=/^([A-Za-z0-9_]+) := '(.*)'$/.exec(s);if(!m)throw Error('Cannot read: '+line);out.get(open.join('/'))[m[1]]=m[2];
 }
 if(open.length)throw Error('NEW without END');return out;
}
