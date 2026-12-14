// One view over the authoritative native block table. Never clone definitions.
export function listNamedBlockDefinitions(document) {
  const table=document?.blocks;
  if(!table)return [];
  const values=table instanceof Map?[...table.values()]:Object.values(table);
  return values.filter(b=>typeof b?.name==='string'&&b.name.trim()&&!b.name.startsWith('*')&&!b.isAnonymous);
}
export function resolveBlockDefinition(document,name) {
  if(typeof name!=='string'||!name.trim())return null;
  return document?.getBlock?.(name)??null;
}
