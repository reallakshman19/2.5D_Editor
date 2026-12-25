// A steel member or cable tray in the drawing: its line, unless the solid is drawn, and mark and section beside it.
import {appendNativeLine} from './ceg-native-entities.js';
import {readSteelMember} from '../../core/engineering/steel-member.js';
/** The line joins the two ends of the member, as in the line diagram; cut-backs shorten the solid only. */
export const steelMemberWriter=texts=>(lines,comp,a,b,layer,solid)=>{
 if(!solid&&!appendNativeLine(lines,a,b,layer))return false;
 const {mark,sectionId,section}=readSteelMember(comp.attributes),text=[mark,sectionId].filter(Boolean).join(' ');
 if(text)texts(lines,text,a,b,layer,solid&&section?Math.max(section.D,section.B||0)/2:0);
 return true;
};
/** Why a member has no solid. */
export const steelWithoutSolid=attributes=>{const {problems}=readSteelMember(attributes);return [...(problems.length?problems:['the cut-backs leave no steel']),'only the member line is drawn'].join('; ');};
