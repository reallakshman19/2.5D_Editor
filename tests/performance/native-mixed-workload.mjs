/** Analytic DXF fixture. This is not the original PEFS drawing. */
export function mixedWorkload(count){
 if(!Number.isSafeInteger(count)||count<4)throw Error('Provide entity count >=4');
 const rows=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',0,'ENDSEC',0,'SECTION',2,'ENTITIES'];
 for(let i=0;i<count;i++){
  const x=(i%100)*100,y=Math.floor(i/100)*100,h=(256+i).toString(16);
  switch(i%4){
   case 0:rows.push(0,'LINE',5,h,8,'0',10,x,20,y,30,0,11,x+10,21,y,31,0);break;
   case 1:rows.push(0,'SPLINE',5,h,8,'0',70,12,71,2,72,6,73,3,74,0,40,0,40,0,40,0,40,1,40,1,40,1,41,1,41,Math.SQRT1_2,41,1,10,x+5,20,y,30,0,10,x+5,20,y+5,30,0,10,x,20,y+5,30,0,12,0,22,1,32,0,13,-1,23,0,33,0);break;
   case 2:rows.push(0,'HATCH',5,h,8,'0',2,'SOLID',70,1,71,0,30,0,91,1,92,1,93,1,72,2,10,x,20,y,40,5,50,0,51,360,73,1,97,0,75,0,76,1,98,0);break;
   default:rows.push(0,'TEXT',5,h,8,'0',10,x,20,y,30,0,40,2,1,'NOTE-'+i,50,0);break;
  }
 }
 rows.push(0,'ENDSEC',0,'EOF','');return new TextEncoder().encode(rows.join('\n'));
}
