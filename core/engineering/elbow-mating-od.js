import {isPinnedCatalogueRow} from './catalogue-authoring.js';
// Explicit model mating geometry only; retain both source values and identities.
export function canAdoptElbowMatingOd(pipe,elbow){
 return isPinnedCatalogueRow(pipe,'PIPE')&&isPinnedCatalogueRow(elbow,'ELBOW')&&pipe.nominalNps===elbow.nominalNps&&!!pipe.schedule&&pipe.schedule===elbow.schedule&&pipe.odMm>0&&elbow.odMm>0&&elbow.centerToEnd>pipe.odMm/2&&pipe.fieldSources?.odMm&&elbow.fieldSources?.odMm&&!(elbow.wallThicknessMm>0&&Math.abs(elbow.wallThicknessMm-pipe.wallThicknessMm)>1e-6);
}
export function adoptElbowMatingOd(pipe,elbow){
 if(!canAdoptElbowMatingOd(pipe,elbow))throw Error('Elbow mating OD requires compatible explicit pinned pipe and elbow records');
 if(pipe.odMm===elbow.odMm)return elbow;
 return {...elbow,odMm:pipe.odMm,fieldSources:{...elbow.fieldSources,odMm:{...pipe.fieldSources.odMm,basis:'DESIGNER_SELECTED_MATCHING_PIPE_END_OD',recordId:pipe.id,source:pipe.source,revision:pipe.revision,previousFittingValue:elbow.odMm,previousFittingSource:elbow.fieldSources.odMm}},matingOdAdvisory:'Model mating OD explicitly adopted from pipe; original elbow catalogue OD retained in provenance; manufacturing geometry not certified.'};
}
