// Orthographic mesh preview of the actual validated section boundary, not a
// catalogue silhouette or substituted bounding box.
export function drawSectionPreview(canvas,mesh,angleDeg){
 canvas.hidden=!mesh;if(!mesh)return;
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,p=mesh.positionsMm,b=mesh.basis;
 const a=angleDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),e=Math.PI/6,ce=Math.cos(e),se=Math.sin(e),points=[];
 let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
 for(let i=0;i<p.length;i+=3){const local=p.slice(i,i+3),v=[0,1,2].map(k=>local[0]*b.x[k]+local[1]*b.y[k]+local[2]*b.z[k]),x=c*v[0]-s*v[1],d=s*v[0]+c*v[1],y=ce*v[2]-se*d;points.push([x,y,ce*d+se*v[2]]);xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}
 const scale=Math.min((w-36)/Math.max(xmax-xmin,1e-12),(h-36)/Math.max(ymax-ymin,1e-12)),project=v=>[w/2+(v[0]-(xmin+xmax)/2)*scale,h/2-(v[1]-(ymin+ymax)/2)*scale];
 ctx.clearRect(0,0,w,h);const tri=[];for(let i=0;i<mesh.indices.length;i+=3){const v=mesh.indices.slice(i,i+3).map(k=>points[k]);tri.push({v,depth:v.reduce((sum,q)=>sum+q[2],0)/3});}tri.sort((a,b)=>a.depth-b.depth);
 for(const {v} of tri){const [u,z,t]=v.map(project);ctx.beginPath();ctx.moveTo(...u);ctx.lineTo(...z);ctx.lineTo(...t);ctx.closePath();ctx.fillStyle='#6799a9';ctx.fill();ctx.strokeStyle='#315d70';ctx.lineWidth=.65;ctx.stroke();}
}
