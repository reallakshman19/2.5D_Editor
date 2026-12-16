// Exact authored route custody and explicit operation/connection ancestry.
// Components are partitioned by their owning source route, not spatial fit.
// An unchanged route may be included as context of an explicitly changed link.
const phaseKey=(phase,id)=>JSON.stringify([phase,id]);
const routeOf=c=>{const source=c.metadata?.source?.routeId,attribute=c.attributes?.ROUTE_ID;return source&&attribute&&source!==attribute?null:source||attribute||null;};
const sorted=a=>[...a].sort((x,y)=>String(x).localeCompare(String(y)));
export function revisionLifecycleGroups({before,after,occurrencesBefore,occurrencesAfter,rows,lineage,connections,independent,aggregate}){
 const routes={before:new Map(),after:new Map()},owners={before:new Map(),after:new Map()},occurrences={before:occurrencesBefore,after:occurrencesAfter};
 for(const [phase,model] of [['before',before],['after',after]])for(const r of model.routes||[]){const list=routes[phase].get(r.id)||[];list.push(r);routes[phase].set(r.id,list);}
 for(const phase of ['before','after'])for(const [source,items] of occurrences[phase])for(const c of items){const id=routeOf(c);if(!routes[phase].has(id))continue;const list=owners[phase].get(id)||[];list.push({source,c,ambiguous:items.length!==1});owners[phase].set(id,list);}
 const parent=new Map(),ensure=(phase,id)=>{if(!routes[phase].has(id))return null;const k=phaseKey(phase,id);if(!parent.has(k))parent.set(k,k);return k;};
 const root=k=>{let r=k;while(parent.get(r)!==r)r=parent.get(r);while(k!==r){const q=parent.get(k);parent.set(k,r);k=q;}return r;};
 function link(keys){const ks=keys.filter(Boolean);if(!ks.length)return;const a=root(ks[0]);for(const k of ks.slice(1))parent.set(root(k),a);}
 const changed=new Map(),connectionKeys=new Map(),lineageKeys=[];
 for(const row of rows){const keys=[];for(const phase of ['before','after'])for(const c of occurrences[phase].get(row.id)||[]){const k=ensure(phase,routeOf(c));if(k)keys.push(k);}changed.set(row.id,keys);if(!independent&&row.status!=='ambiguous')link(keys);}
 if(!independent)for(const l of lineage){const keys=[ensure('before',l.before.routeId),ensure('after',l.after.routeId)];link(keys);lineageKeys.push({row:l,keys:keys.filter(Boolean)});}
 for(const row of connections.rows){const keys=[];for(const phase of ['before','after']){const phaseKeys=[];for(const item of row[phase])for(const e of item.ends){const k=ensure(phase,e.routeId);if(k)phaseKeys.push(k);}keys.push(...phaseKeys);if(row.status!=='ambiguous')link(phaseKeys);}if(!independent&&row.status!=='ambiguous')link(keys);connectionKeys.set(row.id,keys);}
 // Same route identity is explicit only in a same-source comparison. Do not
 // join separate projects simply because route IDs happen to be reused.
 if(!independent)for(const k of [...parent.keys()]){const [phase,id]=JSON.parse(k),other=ensure(phase==='before'?'after':'before',id);if(other)link([k,other]);}
 const buckets=new Map();
 for(const k of parent.keys()){const r=root(k),[phase,id]=JSON.parse(k);if(!buckets.has(r))buckets.set(r,{before:new Set(),after:new Set(),changeIds:new Set(),connectionIds:new Set(),lineage:[],ambiguous:false});buckets.get(r)[phase].add(id);}
 const assign=(entries,field)=>{for(const [id,keys] of entries)for(const k of keys)buckets.get(root(k))[field].add(id);};assign(changed,'changeIds');assign(connectionKeys,'connectionIds');
 for(const {row,keys} of lineageKeys)for(const r of new Set(keys.map(root)))buckets.get(r).lineage.push(row);
 const groups=[];
 for(const b of buckets.values()){
  const beforeRoutes=sorted(b.before),afterRoutes=sorted(b.after),left=beforeRoutes.flatMap(r=>owners.before.get(r)||[]),right=afterRoutes.flatMap(r=>owners.after.get(r)||[]);
  const ambiguous=beforeRoutes.some(r=>routes.before.get(r).length!==1)||afterRoutes.some(r=>routes.after.get(r).length!==1)||[...left,...right].some(x=>x.ambiguous);
  const quantities=aggregate(left.map(x=>x.c),right.map(x=>x.c));if(ambiguous)for(const q of Object.values(quantities))q.completeDelta=null;
  const operations=sorted(new Set(b.lineage.map(l=>l.operation))),changeIds=sorted(b.changeIds),connectionIds=sorted(b.connectionIds);
  groups.push({id:JSON.stringify([beforeRoutes,afterRoutes]),beforeRoutes,afterRoutes,operations,changeIds,connectionIds,lineage:b.lineage,ambiguous,beforeOccurrenceIds:left.map(x=>x.c.id),afterOccurrenceIds:right.map(x=>x.c.id),beforeOccurrences:left.length,afterOccurrences:right.length,quantities});
 }
 return {basis:'authored-route-custody',quantityScope:'Complete owned route occurrences, including unchanged context; groups do not replace whole-project totals.',groups:groups.sort((a,b)=>a.id.localeCompare(b.id))};
}

// Traceable group totals remain separate from the occurrence change register.
const csvCell=v=>{if(v==null)return '';if(typeof v==='number')return Number.isFinite(v)?String(v):'';let s=String(v);if(/^\s*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function revisionLifecycleCsv(receipt,{stale=false}={}){
 const rows=[['groupId','beforeRoutes','afterRoutes','operations','changeIds','connectionIds','quantity','beforeKnown','afterKnown','beforeUnknownCount','afterUnknownCount','completeDelta','knownDelta','ambiguous','staleCurrentModel']];
 for(const g of receipt.lifecycle?.groups||[])for(const [k,v] of Object.entries(g.quantities))rows.push([g.id,JSON.stringify(g.beforeRoutes),JSON.stringify(g.afterRoutes),g.operations.join('+'),JSON.stringify(g.changeIds),JSON.stringify(g.connectionIds),k,v.before.knownSum,v.after.knownSum,v.before.unknownCount,v.after.unknownCount,v.completeDelta,v.knownDelta,g.ambiguous,stale]);
 return rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
