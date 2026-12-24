// Cable tray in generic sizes, until a maker's list is chosen: a base with two plain sides, open at
// the top. The weight is worked out from this shape, without perforation, lids or couplers.
export const TRAY_CATALOGUE_VERSION='generic-tray/1',TRAY_DENSITY=7850;
const SIZES=[[50,[[100,1.2],[150,1.2],[200,1.5],[300,1.5],[450,2],[600,2]]],[100,[[150,1.5],[200,1.5],[300,1.5],[450,2],[600,2],[750,2]]]];
export const TRAY_ROWS=SIZES.flatMap(([D,list])=>list.map(([B,t])=>({id:'TRAY '+B+'x'+D+'x'+t,family:'TRAY',use:'TRAY',shape:'TRAY',D,B,t,massKgM:Math.round((B+2*(D-t))*t*TRAY_DENSITY/1e6*100)/100,note:'Generic size, no maker'})));
