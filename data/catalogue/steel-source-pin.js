// Pinned upstream steel section data. Changing the revision or a digest needs a
// new run of tools/sync-steel-catalogue.mjs; the generated file is never edited by hand.
export const STEEL_REPOSITORY='SteelSections';
export const STEEL_REVISION='89f4da70e2d19999ef2c243fab11aac55561d85a';
export const STEEL_SOURCES=Object.freeze([
 Object.freeze({path:'data/bs_sections_catalog.csv',sha256:'5cdeb1a857595e6b04668a2a555412851ecb677189fe37111a7ddf340b2b7e18'}),
 Object.freeze({path:'data/published_supplement_r01.json',sha256:'7a3a97fac2078080d7d0fd007b7827c469b7e30b8cc78fa34b48b0911ff79605'}),
 Object.freeze({path:'data/published_supplement_r02.json',sha256:'e1d91999b3bc637bff665b56f11d29e79edbc4e8a9b03f0f2dd99f84b23ec6a2'}),
]);
// Saved with every member, so a project states which catalogue its sections came from.
export const STEEL_CATALOGUE_VERSION=STEEL_REPOSITORY+'@'+STEEL_REVISION;
