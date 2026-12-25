// The last options of the pipe tool and of the insert form.
import {lastOptions,keepOptions} from '../js/ui/last-options.js';
const PIPE={size:'',schedule:'',rating:'',cornerMode:'',elbowSubtype:'',elbowEndType:''},INSERT=['subtype','size','rating','schedule','endType','facing','supportType'];
export const pipeOptions=()=>lastOptions('pipe',PIPE);
export function keepPipeOption(field,draft){if(Object.hasOwn(PIPE,field))keepOptions('pipe',{[field]:String(draft[field]??'')});}
const name=c=>'form.'+String(c||'').toLowerCase();
/** What was entered last, for the fields that neither the pipe nor the project fills. */
export function lastInsertValues(ctx){const kept=lastOptions(name(ctx.component)),out={...ctx};for(const k of INSERT)if(kept[k]&&(out[k]===undefined||out[k]===null||out[k]===''))out[k]=kept[k];return out;}
export function keepInsertValue(ctx,field){if(INSERT.includes(field)&&typeof ctx[field]!=='object')keepOptions(name(ctx.component),{[field]:ctx[field]});}
