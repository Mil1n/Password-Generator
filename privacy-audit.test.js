import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AUDIT_ITEMS,AUDIT_SCHEMA,AUDIT_VERSION,MAX_AUDIT_BYTES,emptyAudit,validateAuditAnswers,summarizeAudit,auditRecommendations,serializeAudit,parseAudit} from './privacy-audit.js';

test('empty checklist has no confirmed measures and zero review coverage',()=>{
 const answers=emptyAudit(),summary=summarizeAudit(answers);
 assert.equal(Object.keys(answers).length,AUDIT_ITEMS.length);
 assert.equal(summary.unknown,AUDIT_ITEMS.length);
 assert.equal(summary.coverage,0);assert.equal(summary.yes,0);
 assert.equal(auditRecommendations(answers).length,AUDIT_ITEMS.length);
});
test('coverage counts explicit yes/no/not-applicable; never counts N/A as confirmed',()=>{
 const answers={...emptyAudit(),unique:'yes',strong:'no',manager:'na'};
 const s=summarizeAudit(answers);
 assert.equal(s.reviewed,3);assert.equal(s.yes,1);assert.equal(s.no,1);assert.equal(s.na,1);
 assert.equal(s.applicable,AUDIT_ITEMS.length-1);
 assert.equal(s.coverage,Math.round(3/AUDIT_ITEMS.length*100));
 const all=Object.fromEntries(AUDIT_ITEMS.map(item=>[item.id,'na']));
 const final=summarizeAudit(all);
 assert.equal(final.coverage,100);assert.equal(final.applicable,0);assert.equal(final.yes,0);
});
test('prioritize high-impact negative and unknown actions, exclude confirmed and N/A',()=>{
 const a={...emptyAudit(),unique:'no',strong:'yes',manager:'na'};
 const recs=auditRecommendations(a);
 assert.equal(recs[0].id,'unique');assert.equal(recs[0].status,'no');
 assert.ok(recs.every(r=>!['strong','manager'].includes(r.id)));
 assert.ok(recs.findIndex(r=>r.priority===2)>0);
 const done=Object.fromEntries(AUDIT_ITEMS.map(item=>[item.id,'yes']));
 assert.deepEqual(auditRecommendations(done),[]);
});
test('exact generic status schema round-trips and does not encode account details',()=>{
 const a={...emptyAudit(),sessions:'no',mfa:'yes',passkey:'na'};
 const text=serializeAudit(a),data=JSON.parse(text);
 assert.equal(data.schema,AUDIT_SCHEMA);assert.equal(data.version,AUDIT_VERSION);
 assert.deepEqual(Object.keys(data).sort(),['answers','schema','version']);
 assert.deepEqual(parseAudit(text),a);
 assert.deepEqual(validateAuditAnswers(a),a);
 assert.throws(()=>serializeAudit({...a,account:'person@example.test'}));
 assert.throws(()=>serializeAudit({...a,unique:'secret password'}));
});
test('malformed, oversized and future-version import is rejected atomically',()=>{
 const correct=JSON.parse(serializeAudit(emptyAudit()));
 for(const invalid of [
  'not JSON', '{}', JSON.stringify({...correct,version:2}),
  JSON.stringify({...correct,metadata:{email:'test@example.test'}}),
  JSON.stringify({...correct,answers:{...correct.answers,extra:'yes'}}),
  JSON.stringify({...correct,answers:{...correct.answers,unique:'maybe'}}),
  JSON.stringify({...correct,answers:{...correct.answers,unique:1}}),
  JSON.stringify({...correct,answers:{}}),
  'x'.repeat(MAX_AUDIT_BYTES+1),
 ])assert.throws(()=>parseAudit(invalid));
});
