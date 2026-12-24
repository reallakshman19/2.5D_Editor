// Named materials for walls, slabs, extrusions and profiles: the colour (sRGB) and surface that the
// screen and the GLB get. Display values only, no densities and no product data.
const rows=[
 ['Plaster','#e9e4da',.95],['White paint','#f5f5f2',.8],['Grey paint','#9aa0a6',.8],['Concrete','#a9a8a4',.9],['Brick','#a5543c',.95],['Limestone','#d5cbb3',.85],['Marble','#eceae6',.25],['Granite','#5a5a5e',.35],['Terrazzo','#cfc9c0',.4],['Ceramic tile','#dfe3e4',.3],['Terracotta','#c26b45',.85],
 ['Oak','#c49a62',.65],['Walnut','#6b4a32',.6],['Pine','#deb980',.7],['Plywood','#d2ae7a',.75],['White laminate','#f2f2f0',.45],['Black laminate','#26272a',.45],
 ['Steel','#a7adb4',.4,.9],['Stainless steel','#c8ccd0',.25,1],['Aluminium','#d0d3d6',.35,1],['Brass','#c9a14a',.3,1],['Black metal','#2b2d30',.5,.7],
 ['Glass','#bcd9e2',.05,0,.35],['Fabric grey','#7d8288',1],['Fabric blue','#4a6785',1],['Leather brown','#7b4b2f',.6],['Carpet','#8f8a80',1],['Rubber','#33363a',.9],
];
export const NAMED_MATERIALS=Object.freeze(rows.map(([name,color,roughness,metalness=0,opacity=1])=>Object.freeze({name,color,roughness,metalness,opacity})));
const plain=v=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase(),byName=new Map(NAMED_MATERIALS.map(m=>[plain(m.name),m]));
export const namedMaterial=name=>byName.get(plain(name))||null;
