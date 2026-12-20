import {buildEngineeringExportGraph} from './export-graph.js';
import {cegToUxmlXmlWithWarnings,cegToUxmlBlobWithWarnings} from '../uxml/ceg-uxml-writer.js';
const metadata=snapshot=>({filename:'engineering.uxml',mime:'application/xml',warning:snapshot.model?.uxmlSource?'Edited UXML exported; unsupported source relations may require review':'UXML conversion; use Save project for editable route and attachment fidelity'});
export function serializeEngineeringUxml(snapshot){return {...cegToUxmlXmlWithWarnings(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false}),snapshot.policy),...metadata(snapshot)};}
export function serializeEngineeringUxmlFile(snapshot){return {...cegToUxmlBlobWithWarnings(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false}),snapshot.policy),...metadata(snapshot)};}
