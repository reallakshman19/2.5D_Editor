const NS='http://www.w3.org/2000/svg';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const svg=(tag,attrs)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
export function revisionGeometryPaths(receipt,plane,{status='',sourceId=''}={}){
 const axes={XY:['x','y'],XZ:['x','z'],YZ:['y','z']}[plane];if(!axes)throw Error('Choose a projection plane');const paths=[];
 for(const row of receipt.rows){if(status&&row.status!==status||sourceId&&row.id!==sourceId)continue;
  for(const [phase,records] of [['before',row.beforeGeometry||[]],['after',row.afterGeometry||[]]])for(const g of records){
   const add=(role,points)=>{points=points.filter(Boolean);if(points.length)paths.push({id:row.id,status:row.status,phase,role,points:points.map(p=>axes.map(k=>p[k]))});};
   if(g.ep1&&g.ep2)add('run',[g.ep1,g.cp,g.ep2]);else add('point',[g.supportCoord||g.origin||g.center||g.cp||g.ep1||g.ep2]);
   if(g.bp){const junction=g.cp||g.origin||g.center;if(junction)add('branch',[junction,g.bp]);else add('branch-point',[g.bp]);}
  }
 }
 return paths;
}
// A read-only WCS projected witness, not a fabricated solid or canvas mutation.
export function appendRevisionGeometryView(host,receipt){
 const panel=el('details'),label=el('summary','Revision geometry — projected source points'),plane=el('select'),status=el('select'),source=el('select'),view=el('div');for(const p of ['XY','XZ','YZ']){const o=el('option',p);o.value=p;plane.append(o);}plane.setAttribute('aria-label','Revision projection plane');for(const [value,text] of [['','All change types'],...['added','removed','relocated','modified','ambiguous'].map(x=>[x,x])]){const o=el('option',text);o.value=value;status.append(o);}status.setAttribute('aria-label','Revision change type');for(const [value,text] of [['','All changed occurrences'],...receipt.rows.map(r=>[r.id,r.status+' · '+r.id])]){const o=el('option',text);o.value=value;source.append(o);}source.setAttribute('aria-label','Revision source occurrence');panel.append(label,plane,status,source,el('p','Dashed orange: baseline. Solid teal: current. Centreline/point witness only; no fitting solid inference.'),view);host.append(panel);
 function draw(){view.replaceChildren();const paths=revisionGeometryPaths(receipt,plane.value,{status:status.value,sourceId:source.value});if(!paths.length){view.textContent='No changed source points available';return;}let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;for(const r of paths)for(const [x,y] of r.points){xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}const range=Math.max(xmax-xmin,ymax-ymin,1),scale=460/range,project=([x,y])=>[20+(x-xmin)*scale,480-(y-ymin)*scale],diagram=svg('svg',{viewBox:'0 0 500 500',width:'100%',role:'img','aria-label':'Before and after projected source geometry'});for(const row of paths){const pts=row.points.map(project),color=row.phase==='before'?'#c07622':'#13857a',shape=pts.length===1?svg('circle',{cx:pts[0][0],cy:pts[0][1],r:3,fill:color}):svg('polyline',{points:pts.map(p=>p.join(',')).join(' '),fill:'none',stroke:color,'stroke-width':2,...(row.phase==='before'?{'stroke-dasharray':'5 4'}:{})});const title=svg('title',{});title.textContent=row.phase+' · '+row.status+' · '+row.id+' · '+row.role;shape.append(title);diagram.append(shape);}view.append(diagram);}plane.onchange=status.onchange=source.onchange=draw;panel.ontoggle=()=>{if(panel.open)draw();};
}
