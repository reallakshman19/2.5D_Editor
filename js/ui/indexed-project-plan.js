// The whole-plant overview draws directory bounds. The detail view draws only
// the authored route slice delivered by the current indexed session.
export function attachIndexedPlan(canvas,onSelect,onPoint){
 const ctx=canvas.getContext('2d');let overview=null,detail=null,selected=null,hit=[],paths=[],marker=null,projection=null;
 function draw(){
  if(!ctx)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,ratio=Math.min(devicePixelRatio||1,2);
  if(w<2||h<2)return;
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.fillStyle='#111b27';ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#223344';ctx.lineWidth=1;
  ctx.beginPath();for(let x=0;x<w;x+=32){ctx.moveTo(x,0);ctx.lineTo(x,h);}for(let y=0;y<h;y+=32){ctx.moveTo(0,y);ctx.lineTo(w,y);}ctx.stroke();
  hit=[];projection=null;
  const bounds=(detail?.route.bounds||overview?.bounds)?.slice();
  if(!bounds)return;
  for(const path of paths)for(const p of path){
   bounds[0]=Math.min(bounds[0],p.x);bounds[1]=Math.min(bounds[1],p.y);
   bounds[3]=Math.max(bounds[3],p.x);bounds[4]=Math.max(bounds[4],p.y);
  }
  const [x0,y0,,x1,y1]=bounds,s=Math.min((w-44)/Math.max(1,x1-x0),(h-44)/Math.max(1,y1-y0));
  const x=p=>w/2+(p-(x0+x1)/2)*s,y=p=>h/2-(p-(y0+y1)/2)*s;
  projection={x0:x(0),y0:y(0),s};
  if(detail){
   ctx.strokeStyle='#6ad2cf';ctx.lineWidth=2;ctx.beginPath();
   for(const [a,b,c,d] of detail.segments){ctx.moveTo(x(a),y(b));ctx.lineTo(x(c),y(d));}ctx.stroke();
   if(detail.segments.every(([a,b,c,d])=>a===c&&b===d)){ctx.fillStyle='#6ad2cf';ctx.beginPath();ctx.arc(x(x0),y(y0),4,0,Math.PI*2);ctx.fill();}
  }else{
   for(const row of overview.rows){
    const [a,b,,c,d]=row.bounds,p=x(a),q=y(d),u=Math.max(3,x(c)-p),v=Math.max(3,y(b)-q);
    ctx.fillStyle=row.id===selected?'#f3bc66':'#558b9e';ctx.fillRect(p,q,u,v);hit.push({id:row.id,x:p,y:q,w:u,h:v});
   }
  }
  ctx.strokeStyle='#f3bc66';ctx.lineWidth=3;ctx.beginPath();
  for(const [a,b] of paths){ctx.moveTo(x(a.x),y(a.y));ctx.lineTo(x(b.x),y(b.y));}
  ctx.stroke();
  if(marker){ctx.fillStyle='#f3bc66';ctx.beginPath();ctx.arc(x(marker.x),y(marker.y),4,0,Math.PI*2);ctx.fill();}
  ctx.font='12px system-ui';ctx.fillStyle='#bed0de';
  ctx.fillText(detail?'Route plan · '+detail.segments.length.toLocaleString()+' spans shown':'Plant bounds · '+overview.rows.length.toLocaleString()+' routes shown',12,h-12);
 }
 function pick(event){
  const rect=canvas.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
  if(detail){
   if(projection)onPoint({x:(x-projection.x0)/projection.s,y:(projection.y0-y)/projection.s},8/projection.s);
   return;
  }
  let best=null,distance=8;
  for(const r of hit){
   const delta=Math.hypot(Math.max(r.x-x,0,x-r.x-r.w),Math.max(r.y-y,0,y-r.y-r.h));
   if(delta<distance){distance=delta;best=r.id;}
  }
  if(best)onSelect(best);
 }
 const resize=new ResizeObserver(draw);resize.observe(canvas);canvas.addEventListener('click',pick);
 return {show(next,route,id){overview=next;detail=route;selected=id;paths=[];marker=null;draw();},
  preview(next){paths=next;draw();},mark(point){marker=point;draw();},
  dispose(){resize.disconnect();canvas.removeEventListener('click',pick);}};
}
