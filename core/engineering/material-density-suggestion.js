// E-27: a typical density to offer for a recognised material grade. It is a
// suggestion only: the user must confirm it, and nothing is written silently.
const RULES=[
 [/\b(304|316|321|347|310)L?H?\b|\bA\s*-?\s*(312|358|376|403|182\s*F3\d\d|240\s*(TP)?3\d\d)\b|\bSTAINLESS\b|\bSS\s*3\d\d\b/i,8000,'typical austenitic stainless steel'],
 [/\bA\s*-?\s*(53|105|106|135|181|234|333|334|350|420|516|671|672|691|694)\b|\bAPI\s*-?\s*5L\b|\bA\s*-?\s*335\s*-?\s*P\d+\b|\bCARBON\s+STEEL\b|^\s*CS\b/i,7850,'typical carbon / low-alloy steel'],
];
export function suggestedMaterialDensity(material){
 const text=String(material??'').trim();if(!text)return null;
 for(const [pattern,densityKgM3,family] of RULES)if(pattern.test(text))return {densityKgM3,basis:family+' — confirm against the material standard'};
 return null;
}
