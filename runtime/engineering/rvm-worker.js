import {writeReviewFiles} from '../../formats/rvm/review-files.js';
self.onmessage=({data})=>{
 try{const result=writeReviewFiles(data);self.postMessage({result},result.files.map(f=>f.rvm));}
 catch(e){self.postMessage({error:e.message});}
};
