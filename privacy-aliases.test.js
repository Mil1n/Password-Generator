import test from 'node:test';
import assert from 'node:assert/strict';
import {generateAliases,aliasRandomIndex,ALIAS_FORMATS,ALIAS_LIMITS} from './privacy-aliases.js';

function deterministic(seed=12345678){
  let x=seed>>>0;
  return {getRandomValues(array){for(let i=0;i<array.length;i++){x=(Math.imul(x,1664525)+1013904223)>>>0;array[i]=x;}return array;}};
}
test('all formats enforce exact requested length, ASCII and uniqueness within one batch',()=>{
  for(const format of ALIAS_FORMATS){
    for(const length of [ALIAS_LIMITS.minLength,12,ALIAS_LIMITS.maxLength]){
      const items=generateAliases({format,length,count:10},deterministic(length+format.length));
      assert.equal(items.length,10);assert.equal(new Set(items).size,10);
      for(const name of items){
        assert.equal(name.length,length);
        if(format==='readable')assert.match(name,/^[a-z]{8}\d*$/);
        else if(format==='compact')assert.match(name,/^[a-z][a-z0-9]+$/);
        else assert.match(name,/^[a-z][a-z0-9_]*[a-z0-9]$/);
        assert.ok(!name.includes('@')&&!name.includes('.'));
      }
    }
  }
});
test('readable words always four letters, including minimum length without numeric suffix',()=>{
  const results=generateAliases({format:'readable',length:8,count:10},deterministic());
  assert.ok(results.every(value=>/^[a-z]{8}$/.test(value)));
  const longer=generateAliases({format:'readable',length:24,count:10},deterministic());
  assert.ok(longer.every(value=>/^[a-z]{8}\d{16}$/.test(value)));
});
test('strict format/count/length bounds, no coercion',()=>{
  for(const options of [
    {format:'email'}, {format:'unknown'}, {length:7},{length:25},{length:8.5},{length:'12'},{length:NaN},
    {count:0},{count:11},{count:'2'},{count:1.5},
  ])assert.throws(()=>generateAliases(options,deterministic()),RangeError);
  assert.throws(()=>generateAliases({},null),/crypto/);
});
test('rejection sampling does not use biased tail values and bounded broken entropy fails closed',()=>{
  let calls=0;
  const mock={getRandomValues(array){array[0]=[0xffffffff,5][calls++];return array;}};
  assert.equal(aliasRandomIndex(3,mock),2);assert.equal(calls,2);
  assert.throws(()=>aliasRandomIndex(3,{getRandomValues(a){a[0]=0xffffffff;return a;}}),/crypto/);
  assert.throws(()=>aliasRandomIndex(0,deterministic()),RangeError);
  assert.throws(()=>aliasRandomIndex(7,{getRandomValues(){throw new Error('device');}}),/crypto/);
});
test('duplicates are rejected, never returned as a partial or nonrandom batch',()=>{
  const stuck={getRandomValues(array){array.fill(0);return array;}};
  const single=generateAliases({format:'readable',length:8,count:1},stuck);
  assert.equal(single.length,1);
  assert.throws(()=>generateAliases({format:'readable',length:8,count:2},stuck),/collision/);
});
test('deterministic mock can reproduce exact batch for fixture testing',()=>{
  const first=generateAliases({format:'handle',length:15,count:5},deterministic(42));
  assert.deepEqual(first,generateAliases({format:'handle',length:15,count:5},deterministic(42)));
  assert.notDeepEqual(first,generateAliases({format:'handle',length:15,count:5},deterministic(43)));
});
