// Explicit authored style; absent values inherit the view policy.
export const GUIDE_STYLE_FIELDS=['guideColor','guideLineType','guideLineTypeScale','guideLineWeight'];
export function guideStyleAttributes(old,input){
 const attrs={...old};for(const k of GUIDE_STYLE_FIELDS){if(!Object.hasOwn(input,k))continue;const v=input[k];if(v==null){delete attrs[k];continue;}
  if(k==='guideColor'&&(!Number.isInteger(v)||v<0||v>0xffffff))throw Error('Color must be RGB integer');
  if(k==='guideLineType'&&!['CONTINUOUS','R03_DASHED'].includes(v))throw Error('Choose supported line type');
  if(k==='guideLineTypeScale'&&(!Number.isFinite(v)||v<=0))throw Error('Enter positive dash scale');
  if(k==='guideLineWeight'&&(!Number.isInteger(v)||v<0||v>211))throw Error('Enter lineweight in hundredths of mm');attrs[k]=v;
 }return attrs;
}
export function matchGuideStyle(target,source){return guideStyleAttributes(target,Object.fromEntries(GUIDE_STYLE_FIELDS.map(k=>[k,source?.[k]??null])));}
export function nativeGuideStyle(a={}){return {...(Number.isInteger(a.guideColor)?{trueColor:a.guideColor}:{}),...(a.guideLineType?{lineType:a.guideLineType}:{}),...(Number.isFinite(a.guideLineTypeScale)?{lineTypeScale:a.guideLineTypeScale}:{}),...(Number.isInteger(a.guideLineWeight)?{lineWeight:a.guideLineWeight}:{})};}
