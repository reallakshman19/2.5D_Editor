// A review file names a colour by a number, and plant programs know what each number looks like. These are
// the numbers of AVEVA's own colours, as two public readers of the format (rvmparser, RvmSharp) list them.
// Low numbers first: they exist in every version.
const STANDARD=[
 [1,'#000000'],[2,'#cc0000'],[3,'#ed9900'],[4,'#cccc00'],[5,'#00cc00'],[6,'#00eded'],[7,'#0000cc'],[8,'#dd00dd'],[9,'#cc2b2b'],[10,'#ffffff'],[11,'#f97f70'],[12,'#bfbfbf'],
 [13,'#a8a8a8'],[14,'#8c668c'],[15,'#f4f4f4'],[16,'#8e236b'],[17,'#00ff7f'],[18,'#f4ddb2'],[19,'#edc933'],[20,'#4775ff'],[21,'#ede8aa'],[22,'#ed1189'],[23,'#238e23'],[24,'#ffa500'],
 [25,'#edede0'],[26,'#ed7521'],[27,'#4782b5'],[29,'#2d2d4f'],[30,'#00007f'],[31,'#cc919e'],[32,'#cc5b44'],
 [212,'#518c8c'],[213,'#2d4f4f'],[215,'#ff0000'],[217,'#ff6347'],[224,'#ff7f00'],[228,'#ededd1'],[230,'#99cc33'],[234,'#2d4f2d'],[236,'#00bfcc'],[237,'#75edc6'],[241,'#afe0e5'],
 [244,'#330066'],[245,'#660099'],[246,'#ed82ed'],[248,'#f4f4db'],[250,'#db9370'],[251,'#f4a55e'],[253,'#9e9e5e'],[255,'#8c4414'],
];
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)),known=STANDARD.map(([number,hex])=>[number,rgb(hex)]),found=new Map();
/** The number of the standard colour that looks closest to '#rrggbb'. */
export function standardColour(hex){
 if(!/^#[0-9a-f]{6}$/i.test(hex))return 13;
 if(!found.has(hex)){
  // Weighted so that the eye agrees: green counts most, red more in warm colours and blue more in cold ones.
  const c=rgb(hex),far=([,k])=>{const warm=(c[0]+k[0])/512,[r,g,b]=c.map((v,i)=>v-k[i]);return (2+warm)*r*r+4*g*g+(3-warm)*b*b;};
  found.set(hex,known.reduce((best,k)=>far(k)<far(best)?k:best)[0]);
 }
 return found.get(hex);
}
/** What a standard number looks like, for reading a file back. */
export const colourOf=number=>STANDARD.find(([n])=>n===number)?.[1]??null;
