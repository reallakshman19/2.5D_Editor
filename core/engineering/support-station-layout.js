import {segmentFrame} from './pipe-attachments.js';
// All station inputs are explicit. Exclusions refer to authored attachments;
// no structural support adequacy, physical envelope or load is inferred.
export function planSupportStations(route,segmentId,{startMm,spacingMm,endSetbackMm,exclusionMm,maxStations}){
 const f=segmentFrame(route,segmentId);if(!f||f.segment.kind&&f.segment.kind!=='PIPE')throw Error('Choose a finite straight pipe span');
 if(![startMm,spacingMm,endSetbackMm,exclusionMm].every(Number.isFinite)||startMm<0||spacingMm<=0||endSetbackMm<0||exclusionMm<0)throw Error('Enter nonnegative start/end/exclusion and positive spacing in mm');
 const end=f.length-endSetbackMm,existing=[],warnings=[];
 for(const a of route.engineering||[]){if(a.anchor?.segmentId===segmentId){const fraction=a.anchor.fraction;if(!Number.isFinite(fraction)||fraction<0||fraction>1){warnings.push('Unresolved authored attachment '+a.id);continue;}existing.push({id:a.id,type:a.type,stationMm:fraction*f.length});}const ports=Object.values(a.ports||{});for(const [node,stationMm] of [[f.a,0],[f.b,f.length]])if(ports.includes(node.id))existing.push({id:a.id,type:a.type,stationMm});}
 const stations=[],excluded=[];if(end<startMm)return {stations,excluded,warnings:[...warnings,'No station fits entered start and end setbacks'],lengthMm:f.length};
 const count=Math.floor((end-startMm)/spacingMm)+1;if(!Number.isSafeInteger(count))throw Error('Station count cannot be represented exactly');
 if(maxStations!==undefined&&(!Number.isSafeInteger(maxStations)||maxStations<1))throw Error('Enter a positive whole-number preview capacity');
 if(maxStations!==undefined&&count>maxStations)return {stations,excluded,warnings:[...warnings,'Requested '+count+' stations exceeds entered preview capacity '+maxStations+'; increase capacity or spacing'],lengthMm:f.length,requestedCount:count,capacityExceeded:true};
 existing.sort((a,b)=>a.stationMm-b.stationMm);let first=0,last=0;
 for(let i=0;i<count;i++){const n=startMm+i*spacingMm,low=n-exclusionMm,high=n+exclusionMm;while(first<existing.length&&existing[first].stationMm<low)first++;last=Math.max(last,first);while(last<existing.length&&existing[last].stationMm<=high)last++;const conflicts=existing.slice(first,last);if(conflicts.length){excluded.push({stationMm:n,conflicts});continue;}stations.push({stationMm:n,fraction:n/f.length,point:{x:f.a.x+f.axis.x*n,y:f.a.y+f.axis.y*n,z:f.a.z+f.axis.z*n}});}
 return {stations,excluded,warnings,lengthMm:f.length};
}
