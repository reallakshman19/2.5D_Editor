import {parentPort,workerData} from 'node:worker_threads';
import {attachDocumentWorkerHost} from '../../../runtime/cad/document-worker-host.js';
import {attachSourcePreparationHost} from '../../../runtime/cad/source-preparation-host.js';
const io={listen:fn=>parentPort.on('message',fn),post:(value,transfer)=>parentPort.postMessage(value,transfer||[])};
// Fault injection uses an actual suspended worker thread, not a fake transport.
if(workerData?.pauseBeforeHost)Atomics.wait(new Int32Array(workerData.pauseBeforeHost),0,0);
(workerData==='source'?attachSourcePreparationHost:attachDocumentWorkerHost)(io);
