import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTool, checkExposure } from './security.js';
import { DEFAULTS, createGenerator, readSettings, passwordSignals } from './core.js';
import { HistoryStore, VAULT_KEY } from './vault.js';

test('developer values have correct encodings and use crypto exclusively', () => {
  for (const n of [16,32,64]) {
    assert.equal(Buffer.from(generateTool('token', n), 'base64url').length, n);
    assert.match(generateTool('key', n), new RegExp('^[0-9a-f]{'+(2*n)+'}$'));
  }
  assert.match(generateTool('uuid'), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  const codes = generateTool('recovery',32,20).split('\n');
  assert.equal(codes.length,20);
  assert.equal(new Set(codes).size,20);
  assert.ok(codes.every(code => /^(?:[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-){3}[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(code)));
  assert.throws(() => generateTool('token',32,8,{}), /crypto/);
  assert.throws(() => generateTool('key',3), /range/);
});

test('exposure sends only hash prefix and omits credentials/referrer; never stores results', async () => {
  const secret = 'fixture-only-not-a-real-password';
  const full = Buffer.from(await crypto.subtle.digest('SHA-1',new TextEncoder().encode(secret))).toString('hex').toUpperCase();
  let called = 0;
  const count = await checkExposure(secret,{fetcher:async(url, options)=>{
    called++;
    assert.equal(url,'https://api.pwnedpasswords.com/range/'+full.slice(0,5));
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.cache,'no-store');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers['Add-Padding'],'true');
    assert.equal(options.body,undefined);
    return new Response(full.slice(5)+':42\r\n'+'F'.repeat(35)+':0');
  }});
  assert.equal(count,42);assert.equal(called,1);
  assert.equal(await checkExposure(secret,{fetcher:async()=>new Response('F'.repeat(35)+':0')}),0);
  await assert.rejects(checkExposure(secret,{fetcher:async()=>new Response('invalid')}),/exposureUnavailable/);
  await assert.rejects(checkExposure(secret,{fetcher:async()=>new Response('error',{status:503})}),/exposureUnavailable/);
  const c=new AbortController();c.abort();
  await assert.rejects(checkExposure(secret,{signal:c.signal,fetcher:async()=>{throw Error('must not fetch')}}),{name:'AbortError'});
});

test('custom exclusions and category minima are honored; impossible constraints fail', () => {
  const settings = readSettings({...DEFAULTS,length:24,minUpper:3,minLower:4,minNumbers:4,minSymbols:3,excludedChars:'Aa1!@'});
  const g=createGenerator(settings);
  for(let i=0;i<30;i++){
    const p=g.generate();assert.equal(p.length,24);assert.doesNotMatch(p,/[Aa1!@]/);
    for(const [regex,n] of [[/[A-Z]/g,3],[/[a-z]/g,4],[/\d/g,4],[/[^A-Za-z0-9]/g,3]]) assert.ok((p.match(regex)||[]).length>=n);
  }
  assert.throws(()=>createGenerator({...DEFAULTS,excludedChars:'0123456789'}),/incompatible/);
  assert.throws(()=>createGenerator({...DEFAULTS,length:12,minUpper:8,minLower:8}),/incompatible/);
  assert.throws(()=>readSettings({...DEFAULTS,excludedChars:'😃'}),/invalidExclusions/);
});

test('local patterns distinguish dates, sequences and repeated values without fake entropy', () => {
  assert.equal(passwordSignals('abacus2026!').dictionary,true);
  assert.equal(passwordSignals('A!2024-12-29#').dates,true);
  assert.equal(passwordSignals('ZZ!5432xy').sequences,true);
  assert.equal(passwordSignals('F0oF0oF0o').repeated,true);
  assert.equal(passwordSignals('P@ssw0rd99!').common,true);
});

function storage() {
  const map=new Map();
  return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
}
test('encrypted backup roundtrip, wrong master, tampering and occupied vault preserve old record',async()=>{
  const a=storage(), b=storage(), s=new HistoryStore(a), t=new HistoryStore(b), master='fixture master phrase';
  await s.unlock(master,true);await s.remember('fixture-history-value');s.lock();
  const file=s.exportEncrypted();
  assert.ok(!file.includes(master)&&!file.includes('fixture-history-value'));
  await assert.rejects(t.importEncrypted(file,master+'X'),/wrongMaster/);
  assert.equal(b.getItem(VAULT_KEY),null);
  const bad=JSON.parse(file);bad.record.data = (bad.record.data[0]==='A'?'B':'A')+bad.record.data.slice(1);
  await assert.rejects(t.importEncrypted(JSON.stringify(bad),master),/wrongMaster/);
  const c=new AbortController();c.abort();
  await assert.rejects(t.importEncrypted(file,master,false,c.signal),/vaultChanged/);
  assert.equal(b.getItem(VAULT_KEY),null);
  await t.importEncrypted(file,master);
  assert.equal(t.mode,'off');await t.unlock(master);
  assert.equal(t.entries[0].value,'fixture-history-value');
  const snapshot=b.getItem(VAULT_KEY);
  await assert.rejects(t.importEncrypted(file,master),/backupExists/);
  await assert.rejects(t.importEncrypted(JSON.stringify(bad),master,true),/wrongMaster/);
  assert.equal(b.getItem(VAULT_KEY),snapshot);
});

test('safety lab returns only aggregate indicators, no passwords', async()=>{
 const {localSafetyLab}=await import('./security.js');
 const result=localSafetyLab(['password123','password123','']);
 assert.equal(result.count,2);assert.equal(result.duplicates,1);assert.equal(result.short,2);assert.equal(result.common,2);
 assert.ok(!JSON.stringify(result).includes('password123'));
 assert.throws(()=>localSafetyLab(['x'.repeat(257)]));
});
