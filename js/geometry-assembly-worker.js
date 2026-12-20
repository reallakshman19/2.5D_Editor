import {createAdapterGraph} from '../vendor/pipe-component-data/src/index.js';
import {publishNativeGeometryDocument} from '../formats/uxml/native-geometry-document.js';
import {nativeXmlBlob,readNativeXmlStream} from '../formats/uxml/native-xml-stream.js';
import {createAssemblyRecord} from '../core/engineering/generic-assembly.js';
import {amendSourceGeometry} from '../formats/uxml/source-geometry-amendment.js';
import {attachSourceSection,prepareSourceSection} from '../formats/uxml/source-anchored-section.js';
import {attachSourceGeometry} from '../formats/uxml/source-geometry-authority.js';
import {addAssembly} from '../formats/uxml/authored-geometry-assembly.js';
self.onmessage=async({data})=>{try{
 if(data.operation==='prepare-assembly'){self.postMessage({record:createAssemblyRecord(data.assembly,data.config)});return;}
 if(data.operation==='new'){self.postMessage({document:createAdapterGraph()});return;}
 if(data.operation==='read'){self.postMessage({document:await readNativeXmlStream(data.file)});return;}
 if(data.operation==='amend'){self.postMessage({document:amendSourceGeometry(data.document,data.amendment,data.policy)});return;}
 if(data.operation==='section-preview'){self.postMessage({section:prepareSourceSection(data.document,data.section,data.config)});return;}
 if(data.operation==='section-attach'){self.postMessage({document:attachSourceSection(data.document,data.section,data.config,data.policy)});return;}
 if(data.operation==='attach'){self.postMessage({document:attachSourceGeometry(data.document,data.assembly,data.config,data.policy)});return;}
 if(data.operation==='add'){self.postMessage({document:addAssembly(data.document,data.assembly,data.config)});return;}
 const document=publishNativeGeometryDocument(data.document,data.policy);
 self.postMessage({blob:nativeXmlBlob(document),warnings:document.geometryPublicationWarnings,ledger:document.components.map(c=>({id:c.id,type:c.type,bodies:c.derived?.geometryExchange?.bodies?.map(b=>({id:b.id,kind:b.asset.kind,role:b.role,geometryRef:b.geometryRef}))||[],warning:c.derived?.geometryExchange?.warning||null,recovery:c.derived?.geometryExchange?.recovery||null}))});
}catch(e){self.postMessage({error:e.message});}};
