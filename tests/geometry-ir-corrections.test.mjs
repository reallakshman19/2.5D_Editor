import assert from 'node:assert/strict';
import {recoverNativePipeDimensions} from '../formats/uxml/source-dimension-authority.js';
import {preserveExchange} from '../formats/uxml/imported-geometry-exchange.js';
import {makeBody,envelope,FRAME,IDENTITY_BASIS as basis} from '../vendor/geometry-contract/geometry-contract.mjs';
import {assemblyBody,authoredBodyInputs,ASSEMBLY_SCHEMA} from '../core/engineering/generic-assembly.js';
const units={coordinates:'MM',bore:'MM'},pipe=(raw,derived={})=>({id:'p',type:'PIPE',rawAttributes:raw,derived});
const raw={'OUTSIDE-DIAMETER':323.850006,'WALL-THICKNESS':9.525},p=pipe(raw);
assert.deepEqual(recoverNativePipeDimensions(p,units),[]);assert.deepEqual(p.derived.engineeringGeometry,{odMm:323.850006,wallThicknessMm:9.525});assert.deepEqual(p.rawAttributes,raw);
for(const [label,c,u] of [
 ['conflicting key',pipe({...raw,OUTSIDE_DIAMETER:301}),units],
 ['unknown units',pipe(raw),{coordinates:'X',bore:'MM'}],
 ['contradictory wall',pipe({'OUTSIDE-DIAMETER':20,'WALL-THICKNESS':15}),units],
 ['no invented bore',pipe({BORE:300}),units],
 ['current explicit null',pipe(raw,{engineeringGeometry:{odMm:null,wallThicknessMm:null}}),units],
 ['current editor envelope',pipe(raw,{engineeringAttributes:{},engineeringGeometry:{odMm:200}}),units],
]) {recoverNativePipeDimensions(c,u);assert.notEqual(c.derived.engineeringGeometry?.odMm,323.850006,label);}
const b=makeBody({id:'a',role:'physical',transform:{originMm:[11,22,33],basis},asset:{kind:'box',frame:FRAME,parameters:{lengths:[7,8,9]},resolution:{method:'external'}},provenance:'source measured'});
const valid=envelope([b]);assert.deepEqual(preserveExchange(valid),valid);
const bad={...b,id:'bad',geometryRef:'bad'},both=preserveExchange(envelope([b,bad]));assert.deepEqual(both.bodies,[b]);assert.deepEqual(both.rejectedBodies,[bad]);assert.match(both.warning,/hash/);
assert.deepEqual(preserveExchange(envelope([b,b])).bodies,[]);
const source=authoredBodyInputs({schema:ASSEMBLY_SCHEMA,frame:FRAME,bodies:[b]})[0],edited=assemblyBody({...source,transform:{originMm:[14,22,33],basis}},{tessellation:{radialSegments:48,longitudinalSegments:48}});
assert.equal(edited.geometryRef,b.geometryRef);assert.equal(edited.provenance,b.provenance);assert.deepEqual(edited.transform.originMm,[14,22,33]);
const changed=assemblyBody({...source,parameters:{lengths:[8,8,9]}},{tessellation:{radialSegments:48,longitudinalSegments:48}});assert.notEqual(changed.geometryRef,b.geometryRef);
console.log('PASS: source authority, invalid siblings, explicit nulls, and lossless transform-only editing');
