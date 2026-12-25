import { createCommand, CommandTypes } from '../editor/command-types.js';
import { recordPositions } from '../editor/fixed-collection-change.js';
import { MACRO_COMMAND_ALIASES } from './macro-utils.js';
import {registerEngineeringAttachmentMacros} from './macro-engineering-attachments.js';
import {registerEngineeringDimensionMacros} from './macro-engineering-dimensions.js';
import {registerConnectedEngineeringMacros} from './macro-connected-engineering.js';
import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';
import {
  registerBuiltinCommands,
  getCommandHandler,
  listRegisteredCommandNames,
} from './macro-commands.js';
import {requirePositiveDimensions} from './macro-input-guards.js';
import { registerMacroRouteAutoFitCommands } from './macro-route-auto-fit-commands.js';
import { registerMacroRouteBreakSupportCommands } from './macro-route-break-support-commands.js';
import { registerMacroRouteFlangeCommands } from './macro-route-flange-commands.js';
import { registerAtomicEngineeringCommands } from './macro-atomic-engineering.js';
import { registerCadMacroCommands } from './macro-cad-bridge.js';
import {
  appendMacroScriptResult,
  createMacroScriptReport,
  finalizeMacroScriptReport,
  normalizeMacroScriptError,
  splitMacroScript,
  stripMacroComments,
} from './macro-script-report.js';
import { createMacroScriptLintReport } from './macro-script-lint.js';

let _bootstrapped = false;

function ensureBuiltins() {
  if (_bootstrapped) return;
  registerBuiltinCommands();
  registerMacroRouteAutoFitCommands(getCommandHandler.register);
  registerMacroRouteBreakSupportCommands(getCommandHandler.register);
  registerMacroRouteFlangeCommands(getCommandHandler.register);
  registerEngineeringAttachmentMacros(getCommandHandler.register);
  registerEngineeringDimensionMacros(getCommandHandler.register);
  registerConnectedEngineeringMacros(getCommandHandler.register);
  registerAtomicEngineeringCommands(getCommandHandler.register);
  registerCadMacroCommands(getCommandHandler.register, getCommandHandler);
  for (const [alias, target] of Object.entries(MACRO_COMMAND_ALIASES)) {
    const fn = getCommandHandler(target);
    if (fn && !getCommandHandler(alias)) {
      getCommandHandler.register(alias, (args, ctx) => (getCommandHandler(target) || fn)(args, ctx));
    }
  }
  _bootstrapped = true;
}

export function registerCommand(name, handler) {
  ensureBuiltins();
  return getCommandHandler.register(name, handler);
}

export function listMacroCommands() {
  ensureBuiltins();
  return listRegisteredCommandNames();
}

export function lintMacroScript(script, options = {}) {
  ensureBuiltins();

  return createMacroScriptLintReport(script, {
    sourceName: options.sourceName || 'macro-engine-lint',
    generatedAt: options.generatedAt,
    knownCommands: options.knownCommands || listRegisteredCommandNames(),
    enforceKnownCommands: options.enforceKnownCommands !== false,
    ...(options.mode ? { mode: options.mode } : {}),
  });
}

export function tokenize(line) {
  const cleaned = stripComments(line).trim();
  if (!cleaned) return [];
  const re = /"[^"]*"|\S+/g;
  return [...cleaned.matchAll(re)].map(m => m[0].replace(/^"|"$/g, ''));
}

export function executeMacro(line, context) {
  ensureBuiltins();
  const tokens = tokenize(line);
  if (!tokens.length) return null;
  const cmd = tokens[0].toUpperCase();
  const handler = getCommandHandler(cmd);
  if (!handler) throw new Error(`Unknown command: ${cmd}`);
  requirePositiveDimensions(cmd, tokens.slice(1));
  return handler(tokens.slice(1), context || {});
}

// Session values a script line can change. A rolled-back script must not leave the next command
// continuing from a point or route that no longer exists.
const SESSION_KEYS=['lastPoint','lastEntities','activeRouteId','macroActiveRouteId','workingOrigin','workingAlignment','pipeline','defaultOD','defaultMat','__macroIdCounters'];
function captureSession(context){
 const has=SESSION_KEYS.filter(k=>Object.hasOwn(context,k)),values=Object.fromEntries(has.map(k=>[k,Array.isArray(context[k])?[...context[k]]:context[k]]));
 if(values.__macroIdCounters)values.__macroIdCounters={...values.__macroIdCounters};
 if(values.lastPoint&&typeof values.lastPoint==='object')values.lastPoint={...values.lastPoint};
 if(values.workingOrigin&&typeof values.workingOrigin==='object')values.workingOrigin={...values.workingOrigin};
 const route=context.routeState?{...context.routeState,createdIds:[...(context.routeState.createdIds||[])],pendingTee:context.routeState.pendingTee?{...context.routeState.pendingTee}:context.routeState.pendingTee}:context.routeState,hadRoute=Object.hasOwn(context,'routeState');
 return ()=>{
  for(const k of SESSION_KEYS)if(Object.hasOwn(values,k))context[k]=values[k];else delete context[k];
  if(hadRoute)context.routeState=route;else delete context.routeState;
 };
}
// Native CAD documents have their own command history; only the engineering model is transactional.
const scriptEngine=context=>context?.getCadCoordinator?.()?.hasDocument?.()||context?.cadSession?null:context?.getRouteEngine?.()||null;
function describeTransaction(report,outcome,rollback){
 if(!outcome)return;
 if(rollback){report.rolledBack=outcome.rolledBack===true;if(!report.rolledBack)report.transactionWarning='Script lines were not rolled back: '+outcome.reason;}
 else if(!outcome.collapsed)report.transactionWarning='Script lines keep separate Undo steps: '+outcome.reason;
}

export function executeMacroScriptReport(script, context, options = {}) {
  ensureBuiltins();

  const executableLines = splitMacroScript(script);
  const stopOnError = options.stopOnError !== false;
  const throwOnError = options.throwOnError === true;

  const report = createMacroScriptReport({
    sourceName: options.sourceName || 'macro-script',
    stopOnError,
    startedAt: options.startedAt,
  });

  report.linesTotal = executableLines.length;
  const restoreSession = captureSession(context || {});
  const transaction = scriptEngine(context)?.beginMacroScriptSync?.();

  for (const entry of executableLines) {
    try {
      const result = executeMacro(entry.command, context || {});
      appendMacroScriptResult(report, {
        ok: true,
        line: entry.line,
        lineNo: entry.lineNo,
        command: entry.command,
        raw: entry.raw,
        result,
      });
    } catch (err) {
      appendMacroScriptResult(report, {
        ok: false,
        line: entry.line,
        lineNo: entry.lineNo,
        command: entry.command,
        raw: entry.raw,
        error: normalizeMacroScriptError(err),
      });

      if (stopOnError) break;
    }
  }

  if (transaction) {
    const undo = report.failureCount > 0 && stopOnError;
    describeTransaction(report, undo ? transaction.rollback() : transaction.commit({ sourceName: report.sourceName, lines: report.successCount }), undo);
    if (report.rolledBack) restoreSession();
  }

  finalizeMacroScriptReport(report, {
    linesTotal: executableLines.length,
    finishedAt: options.finishedAt,
  });

  if (throwOnError && !report.ok) {
    const firstFailure = report.results.find((item) => !item.ok);
    const err = new Error(firstFailure?.error?.message || 'Macro script failed');
    err.report = report;
    throw err;
  }

  return report;
}

export function executeMacroScript(script, context) {
  const report = executeMacroScriptReport(script, context, {
    stopOnError: true,
    throwOnError: true,
  });

  return report.results;
}

export function stripComments(line) {
  return stripMacroComments(line);
}

// Ordered async entry point used by the live terminal. Legacy callers retain
// the synchronous API; only explicitly migrated route commands await workers.
// Direct callers and scripts share one ordered session, just like the terminal.
const macroSessions=new WeakMap();
function orderedMacro(context,task){
 const prior=macroSessions.get(context),result=prior?prior.then(task,task):task(),tail=result.then(()=>{},()=>{});
 macroSessions.set(context,tail);tail.then(()=>{if(macroSessions.get(context)===tail)macroSessions.delete(context);});return result;
}
export function executeMacroAsync(line,context={}){return orderedMacro(context,()=>executeMacroInContext(line,context));}
async function executeMacroInContext(line,context){
 const previous=context[ASYNC_ROUTE_CONTEXT],engineBefore=context.getRouteEngine?.(),modelBefore=engineBefore?.getState().model;
 const restoreSession=captureSession(context);
 context[ASYNC_ROUTE_CONTEXT]=true;
 try{
  const result=await executeMacro(line,context),engine=context.getRouteEngine?.(),components=result?.comps||(result?.comp?[result.comp]:[]);
  if(!components.length||!engine?.executeAsync)return result;
  // Preserve the exact authored records (including text, guides and source
  // geometry). They belong to the project, not the imported reference layer.
  const existing=recordPositions(engine.getInlineComponents()),ids=new Set(),aliases=new Map();
  const authored=components.map(c=>{
   let id=c.id;while(existing.has(id)||ids.has(id))id=c.id+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());ids.add(id);aliases.set(c.id,id);return id===c.id?c:{...c,id};
  });
  const committed=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:authored},{source:'macro-authored'}));
  if(!committed)throw Error('Macro component transaction cancelled');
  if(context.lastEntities)context.lastEntities=context.lastEntities.map(c=>aliases.has(c.id)?{...c,id:aliases.get(c.id)}:c);
  if(context.routeState?.createdIds)context.routeState.createdIds=context.routeState.createdIds.map(id=>aliases.get(id)||id);
  return {...result,comps:authored,...(result.comp?{comp:authored[0]}:{}),committedToEngineering:true};
 }catch(error){
  // A rejected command must not advance the terminal session in engineering, CAD, or standalone mode.
  if(!engineBefore||engineBefore.getState().model===modelBefore)restoreSession();
  throw error;
 }
 finally{if(previous===undefined)delete context[ASYNC_ROUTE_CONTEXT];else context[ASYNC_ROUTE_CONTEXT]=previous;}
}
export function executeMacroScriptReportAsync(script,context={},options={}){return orderedMacro(context,()=>executeMacroScriptInContext(script,context,options));}
async function executeMacroScriptInContext(script,context,options){
 const entries=splitMacroScript(script),report=createMacroScriptReport(options);
 report.linesTotal=entries.length;
 const restoreSession=captureSession(context),transaction=await scriptEngine(context)?.beginMacroScript?.();
 let settled=false;
 const settle=async undo=>{
  if(!transaction||settled)return;settled=true;
  describeTransaction(report,await (undo?transaction.rollback():transaction.commit({sourceName:report.sourceName,lines:report.successCount})),undo);
  if(report.rolledBack)restoreSession();
 };
 try{for(const entry of entries){
  let item;
  try{item={...entry,ok:true,result:await executeMacroInContext(entry.command,context)};}
  catch(e){item={...entry,ok:false,error:normalizeMacroScriptError(e)};}
  appendMacroScriptResult(report,item);
  // Result application must precede subsequent commands that consume the
  // component list or route context.
  await options.onResult?.(item);
  if(!item.ok&&report.stopOnError)break;
  await new Promise(resolve=>setTimeout(resolve,0));
 }}catch(error){await settle(true);throw error;}
 await settle(report.failureCount>0&&report.stopOnError);
 finalizeMacroScriptReport(report,{linesTotal:entries.length,finishedAt:options.finishedAt});
 if(options.throwOnError&&!report.ok){const e=Error(report.results.find(r=>!r.ok)?.error?.message||'Macro script failed');e.report=report;throw e;}
 return report;
}
