import {parentPort,workerData} from 'node:worker_threads';
import {attachDocumentWorkerHost} from '../../../runtime/cad/document-worker-host.js';
import {attachSourcePreparationHost} from '../../../runtime/cad/source-preparation-host.js';
const io={listen:fn=>parentPort.on('message',fn),post:(value,transfer)=>parentPort.postMessage(value,transfer||[])};
(workerData==='source'?attachSourcePreparationHost:attachDocumentWorkerHost)(io);
