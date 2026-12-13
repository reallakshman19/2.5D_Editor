import {reducerEndCandidates,selectReducerEndWall} from '../data/catalogue/pipe-end-authority.js';
// Select one physically compatible catalogue set before modelling; retain
// exact source values and reject conflicts. DN100/40 is a preference only.
export async function selectStaged20Catalogue(lib){
 const families=['PIPE','VALVE','FLANGE','FITTING','REDUCER','SUPPORT'];
 const all=(await Promise.all(families.map(f=>lib.loadFamily(f)))).flat(),conflict=id=>lib.hasConflict(id),valid=r=>r.source&&r.id&&!conflict(r.id);
 const pipes=all.filter(r=>r.component==='PIPE'&&valid(r)&&r.odMm>0&&r.wallThicknessMm>0&&r.wallThicknessMm<r.odMm/2&&r.schedule&&r.fieldSources?.odMm&&r.fieldSources?.wallThicknessMm);
 const candidates=[],rejections=[];
 for(const r of all.filter(r=>r.component==='REDUCER'&&valid(r)&&r.subtype==='CONCENTRIC'&&r.length>0&&r.length<2000)){
  const inlet=reducerEndCandidates(r,'inlet',pipes,conflict),outlet=reducerEndCandidates(r,'outlet',pipes,conflict);
  if(!inlet.length||!outlet.length){if(r.size==='100'||r.size==='65')rejections.push({id:r.id,od:r.odMm,inlet:inlet.length,outlet:outlet.length});continue;}
  for(const pipe of inlet){
   const same=f=>f.size===pipe.size&&valid(f)&&f.length>0&&f.length<2000;
   const flange=all.find(f=>f.component==='FLANGE'&&same(f)&&f.subtype==='WN'&&f.rating==='150'&&f.flangeBoreMm>0&&f.flangeHubLengthMm>0&&f.flangeBoltHoleMm>0&&f.flangeHubBaseOdMm>0&&f.flangeHubEndOdMm>0);
   const valve=all.find(f=>f.component==='VALVE'&&same(f)&&f.rating===flange?.rating&&f.endType==='FLANGED'&&f.facing===flange?.facing);
   const tee=all.find(f=>f.component==='TEE'&&same(f)&&f.subtype==='EQUAL'&&f.branchSize===pipe.size&&f.branchCenterToEnd>0&&f.schedule===pipe.schedule&&Math.abs(f.odMm-pipe.odMm)<1e-6);
   const support=all.find(f=>f.component==='SUPPORT'&&valid(f)&&f.size===pipe.size)||all.find(f=>f.component==='SUPPORT'&&valid(f)&&!f.size);
   if(!flange||!valve||!tee||!support)continue;
   for(const b of outlet){const q=selectReducerEndWall(selectReducerEndWall(r,'inlet',pipe,pipes,conflict),'outlet',b,pipes,conflict);
    if(!(q.odMm>q.reducerSmallOdMm&&q.wallThicknessMm>0&&q.reducerSmallWallThicknessMm>0&&q.odMm===pipe.odMm&&q.reducerSmallOdMm===b.odMm))continue;
    const rank=(pipe.size==='100'&&pipe.schedule==='40'?0:pipe.size==='65'&&pipe.schedule==='40'?1:2)+((b.schedule===pipe.schedule)?0:.1);
    candidates.push({rank,rows:{P:pipe,Pout:b,F1:flange,F2:flange,V1:{...valve,hostOd:pipe.odMm,hostWall:pipe.wallThicknessMm},T1:tee,R1:{...r,inletId:pipe.id,outletId:b.id,expectedSmallOd:q.reducerSmallOdMm},S1:{...support,hostOd:pipe.odMm}}});
   }
  }
 }
 candidates.sort((a,b)=>a.rank-b.rank||a.rows.R1.id.localeCompare(b.rows.R1.id)||a.rows.Pout.id.localeCompare(b.rows.Pout.id));
 return {rows:candidates[0]?.rows??null,candidateCount:candidates.length,rejections:rejections.slice(0,100),fallbackPipe:pipes.find(p=>p.size==='100'&&p.schedule==='40')??pipes[0]??null};
}
