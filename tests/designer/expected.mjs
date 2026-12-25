// The hand-check sheets: worked out from the sketches and the catalogue values with plain sums, apart from the app.
// Nothing here imports app code. Lengths in mm, masses in kg.
const d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const CORNERS=[[0,0,1000],[0,0,2500],[6000,0,2500],[6000,3250,2500],[6000,3250,4500],[18000,3250,4500],[19000,4250,4500],[23000,4250,4500]];
const LEGS=CORNERS.slice(1).map((p,i)=>d(p,CORNERS[i])),CENTRELINE=LEGS.reduce((a,b)=>a+b,0);
// Catalogue values: elbow 90 and 45 degrees centre to end, tee centre to end, valve face to face, flange length, reducer length.
const V={150:{e90:229,e45:95,tee:143,gate:267,flange:87},200:{e90:305,e45:127,tee:178,gate:292,flange:100,reducer:152}},GASKET=3.3;
const elbows=v=>4*2*v.e90+2*2*v.e45,set=v=>v.gate+2*v.flange+2*GASKET;
const finished=v=>CENTRELINE-elbows(v)-2*set(v)-2*v.tee-(v.reducer||0);
/** Pipe lengths of the 12 m leg with HV-08 at 1000 and the branch at 6000: the shortest piece is before the valve. */
const shortest=v=>1000-v.e90-set(v)/2;
export const EXPECTED={
 L101:{centreline:CENTRELINE,bare:CENTRELINE-elbows(V[150]),finished:finished(V[150]),shortest:shortest(V[150]),dn200:finished(V[200]),dn200Shortest:shortest(V[200]),ballLess:457-292,cl300Valve:419,cl300Flange:110},
 // 10 columns of 8 m; 26 main beams; J9 widens the second bay by 1200 and raises the lower level by 300.
 frame:{members:68,columnsKg:10*8*46.1,columnsAfterKg:10*8*73.1,beamsAfterM:178.1214,beamsAfterKg:178.1214*40.3},
};
export const totalPipe=route=>{const n=new Map(route.nodes.map(n=>[n.id,[n.x,n.y,n.z]]));return route.segments.filter(s=>!s.kind||s.kind==='PIPE').reduce((sum,s)=>sum+d(n.get(s.from),n.get(s.to)),0);};
