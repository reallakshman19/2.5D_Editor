import {resolveEngineeringEditOwner} from './engineering-edit-owner.js';
import {VALVE_BODY_FIELDS,SUPPORT_BODY_FIELDS} from '../core/engineering/catalogue-body-authoring.js';
import {fittingRefs} from '../core/engineering/legacy-fitting-ports.js';
export function engineeringEditCapabilities(model,component){
 const owner=resolveEngineeringEditOwner(model,component);
 if(!owner)return {owner:null,profileFields:[],placement:false,equipment:false,reason:'Select a source-backed component.'};
 const record=owner.attachment,defs=component.type==='VALVE'?VALVE_BODY_FIELDS:component.type==='SUPPORT'?SUPPORT_BODY_FIELDS:null;
 const profileFields=record&&defs?Object.entries(defs).filter(([k])=>Object.hasOwn(record.payload?.catalogueOverrides||{},k)&&!Object.hasOwn(record.payload?.catalogueFieldSources||{},k)):[];
 const equipment=Boolean(owner.kind==='inline'&&owner.inline.fixed===true&&owner.inline.locked!==true&&['EQUIPMENT-SHELL','NOZZLE'].includes(owner.inline.type));
 const placement=owner.kind==='inline'&&!owner.inline.fixed&&!owner.inline.locked&&!fittingRefs(owner.inline).length;
 const reason=equipment?'Edit through the physical equipment owner.':owner.kind==='span'?'Pipe section dimensions follow the selected pipe specification; use engineering properties or catalogue.':owner.kind==='attachment'?'Installed faces and pinned catalogue dimensions are retained; use compatible catalogue replacement or authored overrides.':placement?'Standalone source: edit placement explicitly; no physical host is inferred.':'Source dimensions and physical connections are retained; use the owning geometry editor.';
 return {owner,profileFields,placement,equipment,reason};
}
