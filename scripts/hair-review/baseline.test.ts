import {createHash} from 'node:crypto';
import {expect, it} from 'vitest';

const load=(path:string)=>import(path);
const {hairPresets}:{hairPresets:Record<string,string|null>[]} = await load('../../public/like520/vector-studio/hairPresets.js');
const {defaultEdits,forCurrentPresets,signature}=await load('./baseline.mjs');
const {same}=await load('./review.js');

// A legacy pass originally covered just the preset names and slot IDs.
function legacyPass() {
  const before=structuredClone(hairPresets);
  before[0].name='旧名称';
  const changes=hairPresets.map((after,index)=>({
    index, before:before[index], after, edits:defaultEdits[index], preview:{},
  })).filter(row=>row.index===0 || Object.keys(row.edits).length);
  return {base:createHash('sha256').update(JSON.stringify(before)).digest('hex'),revision:2,changes};
}

it('recognizes a fully applied pass without mutating its history',()=>{
  const record=legacyPass(), original=structuredClone(record);
  expect(forCurrentPresets(record)).toEqual({base:signature,revision:2,changes:[]});
  expect(record).toEqual(original);
});

it('checks the previous edits even when the preset IDs have not changed',()=>{
  const index=defaultEdits.findIndex((edits:object)=>Object.keys(edits).length>0);
  const edits=structuredClone(defaultEdits);
  edits[index]={};
  const base=createHash('sha256').update(JSON.stringify({presets:hairPresets,edits})).digest('hex');
  const row={index,before:hairPresets[index],after:hairPresets[index],beforeEdits:{},edits:defaultEdits[index],preview:{}};
  expect(forCurrentPresets({base,changes:[row]})).toEqual({base:signature,changes:[]});
  expect(forCurrentPresets({base,changes:[{...row,beforeEdits:row.edits}]}).base).toBe(base);
});

it('keeps mismatched signatures, missing edits and pending preview changes in conflict',()=>{
  const record=legacyPass();
  for(const changes of [
    record.changes.slice(1),
    record.changes.slice(0,-1),
    record.changes.map(row=>({...row,edits:{}})),
    record.changes.map(row=>({...row,preview:{hairBase:false}})),
  ]) {
    expect(forCurrentPresets({...record,changes}).base).toBe(record.base);
  }
});

it('preserves layer order while allowing the editor to reorder transform fields on reset',()=>{
  expect(same({whole:{height:103,y:2,width:101}},{whole:{y:2,width:101,height:103}})).toBe(true);
  expect(same({'extra-1':{},'extra-2':{}},{'extra-2':{},'extra-1':{}})).toBe(false);
});
