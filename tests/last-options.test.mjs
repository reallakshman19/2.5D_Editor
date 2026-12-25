// What a tool keeps for its next use, also after a restart and with damaged values.
import test from 'node:test';
import assert from 'node:assert/strict';
import {lastOptions,keepOptions,forgetPage} from '../js/ui/last-options.js';
const KEY='editor.last-options';
function storage(text=null){const m=new Map(text===null?[]:[[KEY,text]]);Object.defineProperty(globalThis,'localStorage',{configurable:true,writable:true,value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>{m.set(k,String(v));}}});forgetPage();return m;}
test('Values come back after a restart; a new option of a later version gets its first value',()=>{
 storage();const a=lastOptions('valve',{type:'GATE',size:'',level:0});a.type='BALL';a.size='150';keepOptions('valve');forgetPage();
 assert.deepEqual(lastOptions('valve',{type:'GATE',size:'',level:0,joint:'WN'}),{type:'BALL',size:'150',level:0,joint:'WN'});
});
test('Everybody gets the same object, and one tool does not touch another',()=>{
 const m=storage(),a=lastOptions('wall',{height:2700});assert.equal(lastOptions('wall'),a);keepOptions('wall',{height:3000});keepOptions('slab',{height:150});assert.deepEqual(JSON.parse(m.get(KEY)),{wall:{height:3000},slab:{height:150}});
});
test('Damaged or foreign values never stop a tool',()=>{
 for(const text of ['','{','null','[]','7','{"wall":null}','{"wall":[1]}','{"wall":{"height":"tall","sizes":7,"line":null}}']){storage(text);assert.deepEqual(lastOptions('wall',{height:2700,sizes:{door:900},line:'CENTRE'}),{height:2700,sizes:{door:900},line:'CENTRE'},text);}
 storage('{"wall":{"__proto__":{"bad":1},"sizes":{"door":800}}}');const w=lastOptions('wall',{sizes:{door:900,window:1200}});assert.deepEqual(w,{sizes:{door:800,window:1200}});assert.equal({}.bad,undefined);
});
test('Without storage the values last until the page is closed',()=>{
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked');}});forgetPage();keepOptions('pipe',{size:'100'});assert.equal(lastOptions('pipe',{size:''}).size,'100');
});
