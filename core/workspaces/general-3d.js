import {drawing,group,guides,measure,modify,note} from './shared-tools.js';
// Frames, furniture and rooms for GLB. No pipe tools, pipe properties or piping files.
export default {
 id:'general-3d',
 tools:{
  draw:drawing(group('Insert','block',['block']),group('Convert','model',['ocr'])),
  model:{names:{profile:['steel','Profile']},items:['select','-','wall','slab','opening','extrude','profile','-','object','array','material','catalogue','-',modify({also:['scale'],shown:['array']}),group('Guide','guide',guides),'-',note(),measure()]},
 },
 catalogue:'sections',
 toModel:['wall','slab','extrude','opening','steel'],
 // In these menus only the named entries are offered, also when a later version adds more.
 only:{
  '#hifi-menu-check':['#hifi-btn-engineering-inventory','#hifi-btn-engineering-diagnostics'],
  '#hifi-menu-export':['#hifi-btn-export-glb','#hifi-btn-export-dxf','#hifi-btn-export-dxf+.hifi-btn','#hifi-btn-save-dwg','#hifi-btn-export-steel','#hifi-btn-cancel-native-exports'],
 },
 hide:[
  '[data-overlay=support-symbols]',
  '#hifi-stage-top-left .designer-context-menu','[data-section=linked-model-views]',
  '#hifi-viewer-inspector [data-section=advanced-engineering-properties]','#hifi-viewer-inspector [data-section=connections-and-component-operations]',
  ...['reroute-pipe','edit-attachment','topofix','catalogue','fit-branch','isolate-branch','export-uxml'].map(id=>`.three-edit-toolbar [data-command-id="3d.${id}"]`),
 ],
 names:{'hifi-btn-engineering-inventory':'Quantities','hifi-btn-engineering-diagnostics':'Contacts','hifi-btn-export-steel':'Export profiles'},
};
