// A butt-weld end has no flange facing. Keep this separate from missing end type.
const token=value=>String(value??'').trim().toUpperCase();
export const isButtWeld=value=>/^(BW|BUTT[ -]?WELD(?:ED)?)$/.test(token(value));
export function buttWeldFacing(value){
 const facing=token(value);
 return !facing||['NA','N/A','AUTO'].includes(facing)?'NA':facing;
}
