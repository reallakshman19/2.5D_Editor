import {writeReviewFiles} from '../../formats/rvm/review-files.js';
self.onmessage=async({data})=>{
 try{const result=await writeReviewFiles(data);self.postMessage({result},result.files.map(f=>f.rvm));}
 catch(e){self.postMessage({error:e.message});}
};
