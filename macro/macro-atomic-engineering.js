import {appendMacroScriptResult,createMacroScriptReport,finalizeMacroScriptReport,normalizeMacroScriptError,splitMacroScript} from './macro-script-report.js';
import {parseRouteDeltaToken} from './macro-route-edit-results.js';
import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';

export const ATOMIC_ENGINEERING_COMMANDS = Object.freeze([
  'SET_DRY_MASS',
  'ENGINEERING_DIM_LINEAR',
  'ENGINEERING_DIM_ALIGNED',
]);

export function registerAtomicEngineeringCommands(registerFn) {
  const quoteArg = (t) => (/\s/.test(String(t)) && !/^".*"$/.test(String(t)) ? `"${t}"` : String(t));
  for (const name of ATOMIC_ENGINEERING_COMMANDS) {
    registerFn(name, (args, ctx) => {
      const line = [name, ...(args || []).map(quoteArg)].join(' ');
      if (!ctx?.[ASYNC_ROUTE_CONTEXT]) {
        throw new Error(`${name} requires async macro execution or Run engineering batch atomically`);
      }
      return runAtomicEngineeringScript(line, ctx).then((report) => {
        if (!report.ok) throw report.results[0]?.error || new Error(`${name} failed`);
        const first = report.results[0]?.result || {};
        return { ...first, committedToEngineering: true };
      });
    });
  }
}

function parse(line){
 const tokens=line.match(/"[^"]*"|\S+/g)||[],name=tokens.shift()?.toUpperCase(),options=new Map(),pos=[];
 if(!['MOVE','STRETCH','MOVE_BRANCH','SET_DRY_MASS','ENGINEERING_DIM_LINEAR','ENGINEERING_DIM_ALIGNED'].includes(name))throw Error('Atomic engineering mode supports MOVE, STRETCH, MOVE_BRANCH, SET_DRY_MASS and engineering dimensions only');
 const weight=name==='SET_DRY_MASS',dim=name.startsWith('ENGINEERING_DIM_');
 for(const token of tokens){
  const i=token.indexOf('='),value=s=>s.replace(/^"|"$/g,'');
  if(i<0){pos.push(value(token));continue;}
  const key=token.slice(0,i).toUpperCase();
  if(options.has(key)||!(weight?['ROUTE','ID','KG']:dim?['ID','HEIGHT']:['ROUTE',...(name==='MOVE_BRANCH'?['NODE','SEGMENT','DELTA']:[])]).includes(key))throw Error('Invalid or repeated atomic move option: '+key);
  options.set(key,value(token.slice(i+1)));
 }
 if(weight){
  const routeId=options.get('ROUTE'),id=options.get('ID'),kg=Number(options.get('KG'));
  if(pos.length||!routeId||!id||!Number.isFinite(kg)||kg<=0)throw Error('Use SET_DRY_MASS ROUTE=… ID=… KG=positive-number');
  return {name,routeId,id,kg};
 }
 if(dim){
  const id=options.get('ID'),height=Number(options.get('HEIGHT'));
  if(!id||!Number.isFinite(height)||height<=0||pos.length!==3||pos.some(t=>t.startsWith('@')||!t.split(',').every(n=>n.trim()!=='')))throw Error('Use '+name+' id via ID=… HEIGHT=positive-mm and three absolute x,y,z points');
  const points=pos.map(t=>{const {x,y,z}=parseRouteDeltaToken(t);return {x,y,z};});
  return {name:'ENGINEERING_DIM',kind:name.slice('ENGINEERING_'.length),id,height,points};
 }
 const routeId=options.get('ROUTE'),branch=name==='MOVE_BRANCH',nodeId=branch?options.get('NODE'):pos[0],segmentId=options.get('SEGMENT'),raw=branch?options.get('DELTA'):pos[1];
 if(!routeId||!nodeId||pos.length!==(branch?0:2)||(branch&&!segmentId))throw Error(branch?'Use MOVE_BRANCH ROUTE=… SEGMENT=… NODE=… DELTA=x,y,z':'Use '+name+' nodeId x,y,z ROUTE=…');
 if(!raw||!raw.replace(/^@/,'').split(',').every(p=>p.trim()!==''))throw Error('Enter three explicit delta values');
 const {dx,dy,dz}=parseRouteDeltaToken(raw);
 if(!Math.hypot(dx,dy,dz))throw Error('An atomic move requires a nonzero delta');
 return {name,routeId,nodeId,segmentId,dx,dy,dz};
}

export async function runAtomicEngineeringScript(script,ctx={},options={}){
 const entries=splitMacroScript(script),report=createMacroScriptReport({...options,stopOnError:true});
 report.linesTotal=entries.length;
 report.atomic=true;
 report.published=false;
 const fail=(index,error)=>{
  const row=entries[index]??{line:index+1,lineNo:index+1,raw:'',command:''};
  appendMacroScriptResult(report,{...row,ok:false,error:normalizeMacroScriptError(error)});
  return finalizeMacroScriptReport(report,{linesTotal:entries.length});
 };
 const engine=ctx.getRouteEngine?.(),cad=ctx.getCadCoordinator?.();
 if(!engine?.executeEngineeringMoveBatch||cad?.hasDocument?.())return fail(0,Error('Open an engineering project (not native CAD) to run atomic moves'));
 if(!entries.length||entries.length>100)return fail(0,Error('Enter 1 to 100 engineering lines'));
 const operations=[];
 for(const [i,e] of entries.entries())try{operations.push(parse(e.command));}catch(error){return fail(i,error);}
 try{
  const sameOwner=()=>ctx.getRouteEngine?.()===engine&&!ctx.getCadCoordinator?.()?.hasDocument?.()&&(options.isCurrent?.()??true);
  const result=await engine.executeEngineeringMoveBatch(operations,{isCurrent:sameOwner});
  if(!result)return fail(0,Error('Engineering source changed or the batch was cancelled; nothing was applied'));
  report.published=true;
  for(const [i,e] of entries.entries())appendMacroScriptResult(report,{...e,ok:true,result:{...result.outcomes[i],message:operations[i].name+' applied in one engineering batch'}});
  return finalizeMacroScriptReport(report,{linesTotal:entries.length});
 }catch(error){return fail(error.operationIndex??0,error);}
}
