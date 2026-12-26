import {nominalDn} from './nominal-size.js';

const scheduleKey = value => String(value).trim().toUpperCase().replace(/^SCH(?:EDULE)?\s*/,'');
const orderNumber = text => /^\d+(?:\.\d+)?S?$/.test(text) ? parseFloat(text) : Infinity;

export function comparePipeSchedules(a,b) {
  const x=scheduleKey(a),y=scheduleKey(b),first=orderNumber(x),second=orderNumber(y);
  return first===second ? x.localeCompare(y,'en',{numeric:true}) : first-second;
}

export function preferredPipeSizeSteps(value,available) {
  if (!String(value??'').trim()) return available;
  const preferred=new Set(String(value).split(',').map(nominalDn).filter(size=>size>0));
  return available.filter(size=>preferred.has(Number(size)));
}
