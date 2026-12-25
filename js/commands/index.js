// Runs a command of js/commands/list.js in the mode that is open. The page hands in once how things are started
// (js/commands/page.js); the command line, Find, 3D Edit and the keys only name the command.
import {command} from './list.js';
export * from './list.js';
let page=null;
export const commands={
 attach(adapters){page=adapters;return ()=>{if(page===adapters)page=null;};},
 /** 'draw', 'model', 'edit', or null while no page is attached or another tab is open. */
 mode:()=>page?.mode()??null,
 /** Runs a command, given by its row or its id. False when it could not start. */
 run(what,mode=page?.mode()){
  const c=typeof what==='string'?command(what):what,run=c?.runs[mode];if(!page||!run)return false;
  const at=run.indexOf(':'),kind=run.slice(0,at),arg=run.slice(at+1);return page[kind](arg,c,mode);
 },
 /** Is it offered now: its button is shown, and the workspace has the tool. */
 offered(c,mode=page?.mode()){const run=c.runs[mode];return Boolean(page&&run&&page.offered(run,mode));},
 /** Opens an empty drawing when 2D Draw has none. */
 startDrawing(){page?.startDrawing();},
 /** Ends the tool that is running. */
 cancel(){page?.cancel();},
};
