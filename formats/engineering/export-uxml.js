import {buildEngineeringExportGraph} from './export-graph.js';
import {cegToUxmlXmlWithWarnings,cegToUxmlBlobWithWarnings} from '../uxml/ceg-uxml-writer.js';
import {projectFileStem} from '../../core/engineering/project-filenames.js';
const metadata=snapshot=>({filename:projectFileStem(snapshot.projectName)+'.uxml',mime:'application/xml',warning:snapshot.model?.uxmlSource?'Edited UXML exported; unsupported source relations may require review':'UXML conversion; use Save project for editable route and attachment fidelity'});
export function serializeEngineeringUxml(snapshot){return {...cegToUxmlXmlWithWarnings(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false})),...metadata(snapshot)};}
export function serializeEngineeringUxmlFile(snapshot){return {...cegToUxmlBlobWithWarnings(buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false})),...metadata(snapshot)};}
