import {attachDocumentWorkerHost} from './document-worker-host.js';
attachDocumentWorkerHost({listen:fn=>self.addEventListener('message',e=>fn(e.data)),post:(value,transfer)=>self.postMessage(value,transfer||[])});
