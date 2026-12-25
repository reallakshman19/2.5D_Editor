// Writes an RVM review file, laid out as AVEVA's own programs export it: big-endian chunks that name the
// place of the next one, a tree of named groups, and shapes inside the groups. No server, no second program.
//
// A node is {name, colour, shapes, children}; `colour` is a standard number (standard-colours.js).
// A shape is {kind, at, x, z, …} in mm, Z up: `at` its middle, x and z its own axes, and by kind
//   cylinder {radius, length}            along z
//   cone     {from, to, length, shift}   along z from radius `from` to `to`; the end is moved by `shift` along x
//   torus    {bend, radius, angle}       about z from x towards y; `at` is the centre of the bend
//   pyramid  {base, top, height}         square, along z
//   sphere   {radius}
//   faces    {box, data}                 made by faces.js
import {along,cross} from './exact-shapes.js';
const utf8=new TextEncoder(),GREY=13;

class Bytes{
 constructor(){this.all=new Uint8Array(1<<16);this.view=new DataView(this.all.buffer);this.at=0;}
 room(n){if(this.at+n<=this.all.length)return;const next=new Uint8Array(Math.max(this.at+n,2*this.all.length));next.set(this.all.subarray(0,this.at));this.all=next;this.view=new DataView(next.buffer);}
 whole(...list){this.room(4*list.length);for(const v of list){this.view.setUint32(this.at,v);this.at+=4;}}
 real(...list){this.room(4*list.length);for(const v of list){this.view.setFloat32(this.at,v);this.at+=4;}}
 raw(data){this.room(data.length);this.all.set(data,this.at);this.at+=data.length;}
 // Text is counted in groups of four bytes and filled up with zeros.
 text(value){const data=utf8.encode(value),words=Math.ceil(data.length/4);this.whole(words);this.room(4*words);this.all.fill(0,this.at,this.at+4*words);this.all.set(data,this.at);this.at+=4*words;}
 chunk(id,version,inside=()=>{}){this.whole(...[...id].map(c=>c.charCodeAt(0)));const place=this.at;this.whole(0,1,version);inside();this.view.setUint32(place,this.at);}
}

const box=(o,x,y,z)=>o.real(-x,-y,-z,x,y,z);
/** The smallest box around part of a ring: it bulges out where the bend passes a quarter turn. */
function torusBox({bend,radius,angle}){
 const far=bend+radius,near=bend-radius,xs=[],ys=[];for(const a of [0,angle])for(const r of [far,near]){xs.push(r*Math.cos(a));ys.push(r*Math.sin(a));}
 for(let q=1;q*Math.PI/2<angle;q++){xs.push(far*Math.round(Math.cos(q*Math.PI/2)));ys.push(far*Math.round(Math.sin(q*Math.PI/2)));}
 return [Math.min(...xs),Math.min(...ys),-radius,Math.max(...xs),Math.max(...ys),radius];
}
// The number of each kind in the format, its box in its own axes, and its measures.
const KINDS={
 pyramid:[1,(o,s)=>{const w=Math.max(s.base,s.top)/2;box(o,w,w,s.height/2);o.real(s.base,s.base,s.top,s.top,0,0,s.height);}],
 torus:[4,(o,s)=>{o.real(...torusBox(s),s.bend,s.radius,s.angle);}],
 cone:[7,(o,s)=>{const h=s.length/2,m=s.shift/2,r=Math.max(s.from,s.to);o.real(Math.min(-s.from-m,m-s.to),-r,-h,Math.max(s.from-m,m+s.to),r,h,s.from,s.to,s.length,s.shift,0,0,0,0,0);}],
 cylinder:[8,(o,s)=>{box(o,s.radius,s.radius,s.length/2);o.real(s.radius,s.length);}],
 sphere:[9,(o,s)=>{box(o,s.radius,s.radius,s.radius);o.real(2*s.radius);}],
 faces:[11,(o,s)=>{o.real(...s.box);o.raw(s.data);}],
};
/** A point inside a shape, for the reference point of its group. */
export const middle=s=>s.kind==='torus'?along(along(s.at,s.x,s.bend*Math.cos(s.angle/2)),cross(s.z,s.x),s.bend*Math.sin(s.angle/2)):s.at;

/**
 * @param {{program:string, project:string, name:string, root:Object, date?:Date}} file
 * @returns {ArrayBuffer}
 */
export function writeRvm({program,project,name,root,date=new Date()}){
 const o=new Bytes(),[day,month,,year]=date.toString().split(' '),clock=[date.getHours(),date.getMinutes(),date.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
 o.chunk('HEAD',2,()=>{for(const t of [program,'Review model',`${day} ${month} ${String(date.getDate()).padStart(2)} ${clock} ${year}`,program,'Unicode UTF-8'])o.text(t);});
 o.chunk('MODL',1,()=>{o.text(project);o.text('/'+name);});
 (function group({name,colour=GREY,shapes=[],children=[]}){
  o.chunk('CNTB',2,()=>{o.text(name);o.real(...(shapes.length?middle(shapes[0]):[0,0,0]));o.whole(colour);});
  for(const s of shapes){
   const [number,measures]=KINDS[s.kind],y=cross(s.z,s.x);
   // The placement gives metres.
   o.chunk('PRIM',1,()=>{o.whole(number);o.real(...[...s.x,...y,...s.z,...s.at].map(v=>v/1000));measures(o,s);});
  }
  children.forEach(group);o.chunk('CNTE',2);
 })(root);
 o.chunk('END:',1);return o.all.slice(0,o.at).buffer;
}
