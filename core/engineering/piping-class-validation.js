import {classNominal} from './catalogue-class-rules.js';
import {authoredPipeSpecificationValues} from './connected-pipe-specification.js';
import {PRESSURE_BASES} from './process-properties.js';
import {routeDependencies} from './route-dependencies.js';

const clean = value => String(value ?? '').trim().toUpperCase();
const present = value => value !== null && value !== undefined && String(value).trim() !== '';
const schedules = value => clean(value).replace(/^SCH(?:EDULE)?[\s.]*/, '').replace(/^S(?=\d)/,'');
const endForm = value => clean(value).replace(/[\s-]/g,'').replace(/^BUTTWELD$/,'BW');
const families = new Set(['PIPE','ELBOW','TEE','REDUCER','OLET','VALVE','FLANGE','CAP','GASKET','COUPLING','UNION','LINE_BLANK','STRAINER','FILTER']);
const branchRequired = new Set(['TEE','REDUCER']);
const ruleFields = [['schedules','schedule',schedules],['branchSchedules','branchSchedule',schedules],
  ['materials','material',clean],['endForms','endType',endForm]];
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const required = (value,label) => {
  if (typeof value !== 'string' || !value.trim()) throw Error(label+' is required');
  return value.trim();
};
function list(values,field,parse) {
  if (!Array.isArray(values) || !values.length || values.some(value => !['number','string'].includes(typeof value) || !parse(value))) {
    throw Error(field+' requires at least one explicit value');
  }
  return [...new Set(values.map(parse))];
}

export function normalizeClassQualification(input) {
  if (!object(input) || input.schemaVersion !== 1 || !object(input.source)) throw Error('Use a version 1 class qualification with a source document and edition');
  const source = {document:required(input.source.document,'Source document'),edition:required(input.source.edition,'Source edition')};
  const ids = new Set(), ref = row => {
    if (!object(row)) throw Error('Every qualification rule must be an object');
    const id = required(row.id,'Rule ID'), reference = required(row.reference,'Rule source locator');
    if (ids.has(id)) throw Error('Duplicate qualification rule '+id);
    ids.add(id);
    return {id,reference};
  };
  if (!Array.isArray(input.sections) || !Array.isArray(input.service)) throw Error('Qualification sections and service must be arrays');
  const sections = input.sections.map(row => {
    const base = ref(row), component=clean(row.component),size=classNominal(row.size),branchSize=classNominal(row.branchSize);
    if (!families.has(component) || !size || branchRequired.has(component)&&!branchSize || present(row.branchSize)&&!branchSize) {
      throw Error('Enter an exact family, DN/NPS and applicable branch size for '+base.id);
    }
    const fields = Object.fromEntries(ruleFields.filter(([field]) => Object.hasOwn(row,field))
      .map(([field,,parse]) => [field,list(row[field],field,parse)]));
    if (!Object.keys(fields).length) throw Error('Section '+base.id+' needs approved schedules, materials or end forms');
    return {...base,component,size,...(branchSize?{branchSize}:{}),...fields};
  });
  const service=input.service.map(row => {
    const base=ref(row), kind=clean(row.case),pressureBasis=clean(row.pressureBasis);
    const {minTemperatureC,maxTemperatureC,maxPressureKPa}=row;
    if (kind!=='OPERATING'||!PRESSURE_BASES.includes(pressureBasis)||
        ![minTemperatureC,maxTemperatureC,maxPressureKPa].every(Number.isFinite)||minTemperatureC < -273.15||
        minTemperatureC>maxTemperatureC||maxPressureKPa<0) {
      throw Error('Service rule '+base.id+' requires an operating band in °C, maximum pressure in kPa and GAUGE or ABSOLUTE basis');
    }
    return {...base,case:kind,pressureBasis,minTemperatureC,maxTemperatureC,maxPressureKPa,
      ...(Object.hasOwn(row,'materials')?{materials:list(row.materials,'materials',clean)}:{})};
  });
  return {schemaVersion:1,source,sections,service};
}

const finding = (check,status,reason,rules=[]) => ({check,status,reason,rules:rules.map(({id,reference})=>({id,reference}))});
const variants = (size,nps) => [classNominal(size),present(nps)?classNominal('NPS '+nps):''].filter(Boolean);
const priority = row => Number(Boolean(row.branchSize));
function checkSections(pack,type,values) {
  const own=variants(values.size,values.catalogueNominalNps),branch=variants(values.branchSize,values.catalogueBranchNps);
  if (!own.length || branchRequired.has(type)&&!branch.length) return [finding('section','UNKNOWN','Nominal section or branch size is unresolved')];
  const family=pack.sections.filter(row=>row.component===type);
  const matching=family.filter(row=>own.includes(row.size)&&(!row.branchSize||branch.includes(row.branchSize)));
  if (!matching.length) return [finding('section',family.length?'FAIL':'UNKNOWN',
    family.length?'Section is absent from the declared family list':'No section rules for this family',family)];
  const level=Math.max(...matching.map(priority)),exact=matching.filter(row=>priority(row)===level);
  const checks=[];
  for (const [field,key,parse] of ruleFields) {
    const rows=exact.filter(row=>row[field]);
    if (!rows.length) continue;
    const value=parse(values[key]),choices=rows.map(row=>row[field].slice().sort().join('\n'));
    if (new Set(choices).size>1) checks.push(finding(key,'UNKNOWN','Applicable rules disagree',rows));
    else if (!value) checks.push(finding(key,'UNKNOWN','Effective '+key+' is unspecified',rows));
    else {
      const ok=rows[0][field].includes(value);
      checks.push(finding(key,ok?'PASS':'FAIL',value+(ok?' is permitted':' is outside the approved list'),rows));
    }
  }
  return checks;
}

function checkService(pack,v) {
  const {temperature1C,pressure1KPa,pressure1Basis}=v;
  if (![temperature1C,pressure1KPa].every(Number.isFinite)||!PRESSURE_BASES.includes(pressure1Basis)) {
    return finding('operating P1/T1','UNKNOWN','Temperature, pressure and pressure basis are required');
  }
  const materials=clean(v.material);
  const applicable=pack.service.filter(row=>!row.materials||row.materials.includes(materials));
  const basis=applicable.filter(row=>row.pressureBasis===pressure1Basis);
  const inBand=basis.filter(row=>temperature1C>=row.minTemperatureC&&temperature1C<=row.maxTemperatureC);
  const explicit=inBand.filter(row=>row.materials);
  const matches=explicit.length?explicit:inBand;
  if (!matches.length) return finding('operating P1/T1','UNKNOWN',
    !applicable.length?'No sourced operating band for this material':!basis.length?'No sourced band with the declared pressure basis':'Temperature is outside the sourced bands',basis);
  const maxValues=new Set(matches.map(row=>row.maxPressureKPa));
  if (maxValues.size>1) return finding('operating P1/T1','UNKNOWN','Overlapping source bands give different pressure limits',matches);
  const limit=matches[0].maxPressureKPa;
  return finding('operating P1/T1',pressure1KPa<=limit?'PASS':'FAIL',pressure1KPa+' kPa '+pressure1Basis+
    ' at '+temperature1C+' °C against '+limit+' kPa '+pressure1Basis,matches);
}

export function classQualificationContext(route,registry) {
  const id=route.specTemplateId,revision=route.specTemplateRevision??null,registered=registry?.get(id);
  const input=route.specBase?.qualification ?? registered?.values?.qualification;
  let pack=null, reason='';
  if (!id) reason='No project piping class assigned';
  else if (registry&&(!registered||registered.revision!==revision)) reason='The assigned project class revision is unavailable';
  else if (!input) reason='Class has no sourced qualification pack';
  else try {pack=normalizeClassQualification(input);} catch(error) {reason=error.message;}
  return {id:id||null,revision,pack,reason};
}

export function validateClassOccurrence(context,type,values) {
  const {pack,id,revision,reason}=context;
  const checks=!pack?[finding('class','UNKNOWN',reason)]:[...checkSections(pack,type,values),checkService(pack,values)];
  if (pack&&[values.temperature2C,values.temperature3C].some(Number.isFinite)) checks.push(finding('additional temperatures','UNKNOWN','No paired pressure cases are declared for T2/T3'));
  if (pack&&Number.isFinite(values.hydroPressureKPa)) checks.push(finding('hydrotest','UNKNOWN','No separately qualified hydrotest temperature and limit'));
  const status=checks.some(row=>row.status==='FAIL')?'FAIL':checks.some(row=>row.status==='UNKNOWN')?'UNKNOWN':'PASS';
  return {id,revision,source:pack?.source||null,status,checks};
}

export function pipeClassValues(route,span) {
  const values=authoredPipeSpecificationValues(route.spec,span.properties);
  return {...values,material:values.materialGrade||values.material};
}

export function fittingClassValues(route,record) {
  const p={...record.payload,...record.properties};
  return {...route.spec,...p,material:p.materialGrade||p.material||route.spec?.materialGrade||route.spec?.material,
    branchSchedule:p.branchSchedule||p.smallSchedule||null};
}

export function* routeClassResults(route,context=classQualificationContext(route)) {
  for (const span of route.segments||[]) if (!span.kind||span.kind==='PIPE') {
    yield {id:span.id,type:'PIPE',...validateClassOccurrence(context,'PIPE',pipeClassValues(route,span))};
  }
  for (const record of route.engineering||[]) if (families.has(record.type)) {
    yield {id:record.id,type:record.type,...validateClassOccurrence(context,record.type,fittingClassValues(route,record))};
  }
}

export function classChangeProblems(before,after) {
  const current=classQualificationContext(after);
  if (!current.pack || before===after) return [];
  const previous=classQualificationContext(before),prior=routeDependencies(before),problems=[];
  const reassigned=previous.id!==current.id||previous.revision!==current.revision;
  function check(record,old,type,values) {
    if (!reassigned&&record===old) return;
    const next=validateClassOccurrence(current,type,values(after,record));
    if (next.status!=='FAIL') return;
    const baseline=!reassigned&&old?validateClassOccurrence(previous,type,values(before,old)).checks:[];
    const conflicts=next.checks.filter(row=>row.status==='FAIL'&&!baseline.some(p=>p.status==='FAIL'&&p.check===row.check&&p.reason===row.reason));
    if (conflicts.length) problems.push({parts:[{routeId:after.id,id:record.id}],kind:'class',
      text:current.id+' r'+current.revision+' · '+conflicts.map(row=>row.reason).join(' · ')});
  }
  for (const span of after.segments) if (!span.kind||span.kind==='PIPE') {
    check(span,before.segments[prior.segments.get(span.id)],'PIPE',pipeClassValues);
  }
  for (const record of after.engineering||[]) if (families.has(record.type)) {
    check(record,before.engineering?.[prior.attachments.get(record.id)],record.type,fittingClassValues);
  }
  return problems;
}
