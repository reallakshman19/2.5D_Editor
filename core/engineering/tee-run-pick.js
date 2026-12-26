import {teePipeBasis} from './production-tee.js';
import {routeLineNumber} from './line-number.js';

const mm = n => Number(n.toFixed(2)) + ' mm';
const xyz = ({x,y,z}) => ({x,y,z});
function branchDirections(axis) {
  const trial = Math.abs(axis.z) < 0.99 ? {x:0,y:0,z:1} : {x:1,y:0,z:0};
  const cross = (a,b) => ({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
  const normal = cross(axis,trial), norm = Math.hypot(normal.x,normal.y,normal.z);
  const first = {x:normal.x/norm,y:normal.y/norm,z:normal.z/norm};
  const second = cross(first,axis), reverse = v => ({x:-v.x,y:-v.y,z:-v.z});
  return [first,reverse(first),second,reverse(second)];
}

export function resolveTeeRunPick(model,hit) {
  const {a,b,axis,length,route,values} = teePipeBasis(model,hit), {station} = hit;
  if (!Number.isFinite(station) || station < -1e-6 || station > length+1e-6) throw Error('Pick a station on the current pipe span.');
  const point = {x:a.x+axis.x*station,y:a.y+axis.y*station,z:a.z+axis.z*station};
  const vertical = Math.hypot(axis.x,axis.y) < 1e-6;
  const elevation = vertical ? mm(Math.min(a.z,b.z))+' to '+mm(Math.max(a.z,b.z)) : mm(point.z);
  const line = (routeLineNumber(route)||hit.routeId)+' / '+hit.segmentId;
  return {...hit,pipe:{a:xyz(a),b:xyz(b),values:{size:values.size,schedule:values.schedule}},point,length,vertical,line,
    end:station<=length/2?'from':'to',directions:branchDirections(axis),label:line+' · EL '+elevation};
}

export function teePickOptions(item,mode,{exact=false}={}) {
  if (mode==='INTERIOR') return [item];
  return (item.vertical||exact ? ['from','to'] : [item.end]).map(end => {
    const point = end==='from' ? item.pipe.a : item.pipe.b;
    return {...item,point,end,label:item.line+' · EL '+mm(point.z)+' · '+end};
  });
}
