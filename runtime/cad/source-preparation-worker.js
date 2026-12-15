import {attachSourcePreparationHost} from './source-preparation-host.js';
attachSourcePreparationHost({listen:fn=>self.addEventListener('message',e=>fn(e.data)),post:(value,transfer)=>self.postMessage(value,transfer||[])});
