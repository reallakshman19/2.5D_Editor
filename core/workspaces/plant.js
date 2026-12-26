import {drawing,group,guides,measure,modify,note} from './shared-tools.js';
// Piping, steel, cable tray, equipment and supports in one model.
export default {
 id:'plant',
 tools:{
  draw:drawing(group('Insert','block',['block','valve','flange','tee','support']),group('Convert','model',['ocr','auto-bend','auto-tee'])),
  model:{names:{line:['pipe','Pipe'],polyline:['run','Pipe run'],profile:['steel','Steel'],'connect-branch':['tee','Connect branch']},items:['select','-','line','polyline',group('Fitting','valve',['valve','flange','tee','reducer','olet','connect-branch']),'profile','tray','support','equipment','catalogue','-',
   modify(),group('Guide','guide',guides),'-',note(),measure(),group('Convert','model',['auto-bend','auto-tee'])]},
 },
 catalogue:'components',
 toModel:['pipe','steel','tray'],
 only:{},hide:[],names:{},
};
