import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {FILE_LIMIT, FILE_ITERATIONS, HEADER_SIZE, canUseLocalFiles, safeOutputName, parseEnvelope, encryptFile, decryptFile, mountFiles} from './privacy-files.js';

const phrase='long unique passphrase for fixture';
const data=Uint8Array.from([0,255,1,5,128,9,0,42]);
const opts={cryptoImpl:webcrypto};

test('loopback gate exact secure top-level Privacy page only',()=>{
  const ok=url=>canUseLocalFiles(new URL(url),true,true);
  for(const url of ['http://127.0.0.1:8000/privacy.html','http://localhost:9000/privacy.html',
    'http://[::1]:8000/privacy.html','https://localhost/Password-Generator/privacy.html'])assert.equal(ok(url),true,url);
  for(const url of ['https://mil1n.github.io/apps/password/privacy.html','http://localhost.evil/privacy.html',
    'http://127.0.0.2/privacy.html','http://localhost/apps/password/privacy.html','http://localhost/privacy.html?foo=bar',
    'file:///privacy.html','http://localhost/index.html','http://192.168.1.1/privacy.html'])assert.equal(ok(url),false,url);
  assert.equal(canUseLocalFiles(new URL('http://localhost/privacy.html'),false,true),false);
  assert.equal(canUseLocalFiles(new URL('http://localhost/privacy.html'),true,false),false);
});
test('binary roundtrip preserves data and authenticated filename, encrypted metadata not visible',async()=>{
  const name='тестовый-файл.data';
  const encrypted=await encryptFile(data,name,phrase,opts);
  assert.ok(encrypted instanceof Uint8Array);
  assert.equal(Buffer.from(encrypted).includes(Buffer.from(name)),false);
  assert.equal(Buffer.from(encrypted).includes(Buffer.from(data)),false);
  const envelope=parseEnvelope(encrypted);
  assert.equal(envelope.header.length,HEADER_SIZE);
  assert.equal(new DataView(envelope.header.buffer).getUint32(12),FILE_ITERATIONS);
  assert.equal(envelope.salt.length,16);assert.equal(envelope.iv.length,12);
  const decrypted=await decryptFile(encrypted,phrase,opts);
  assert.equal(decrypted.filename,name);assert.deepEqual(decrypted.data,data);
});
test('identical file and phrase produce independent random salt/IV/ciphertext',async()=>{
  const [a,b]=await Promise.all([encryptFile(data,'fixture.bin',phrase,opts),encryptFile(data,'fixture.bin',phrase,opts)]);
  const x=parseEnvelope(a),y=parseEnvelope(b);
  assert.notDeepEqual(x.salt,y.salt);assert.notDeepEqual(x.iv,y.iv);assert.notDeepEqual(x.ciphertext,y.ciphertext);
});
test('wrong phrase, authenticated header changes, ciphertext/tag tampering fail without plaintext',async()=>{
  const encrypted=await encryptFile(data,'f.bin',phrase,opts);
  await assert.rejects(decryptFile(encrypted,'different valid phrase',opts),/authentication-failed/);
  for(const index of [16,32,HEADER_SIZE,encrypted.length-1]){
    const changed=encrypted.slice();changed[index]^=1;
    await assert.rejects(decryptFile(changed,phrase,opts),/authentication-failed/);
  }
  for(const index of [0,8,9,10,11,12,44]){
    const changed=encrypted.slice();changed[index]^=1;
    await assert.rejects(decryptFile(changed,phrase,opts),/invalid-envelope/);
  }
});
test('malformed bounds, invalid secret and unsafe output names',async()=>{
  await assert.rejects(encryptFile(new Uint8Array(FILE_LIMIT+1),'f',phrase,opts),/file-too-large/);
  await assert.rejects(encryptFile(data,'','a'.repeat(12),opts),/invalid-filename/);
  await assert.rejects(encryptFile(data,'x'.repeat(1025),phrase,opts),/invalid-filename/);
  await assert.rejects(encryptFile(data,'f','short',opts),/passphrase/);
  await assert.rejects(encryptFile(data,'f',' '.repeat(12),opts),/passphrase/);
  assert.throws(()=>parseEnvelope(new Uint8Array(20)),/invalid-envelope/);
  const encrypted=await encryptFile(data,'../../dangerous.exe',phrase,opts);
  assert.equal((await decryptFile(encrypted,phrase,opts)).filename,'decrypted-file.bin');
  assert.throws(()=>parseEnvelope(encrypted.subarray(0,encrypted.length-1)),/invalid-envelope/);
  for(const name of ['../test','C:\\dir\\file','NUL.txt','.hidden','test.','a\u202eb.txt','COM¹'])assert.equal(safeOutputName(name),'decrypted-file.bin',name);
  assert.equal(safeOutputName('Привет world.txt'),'Привет world.txt');
});
test('empty payload file roundtrips without fake content',async()=>{
  const encrypted=await encryptFile(new Uint8Array(0),'empty.txt',phrase,opts);
  const opened=await decryptFile(encrypted,phrase,opts);
  assert.equal(opened.data.length,0);assert.equal(opened.filename,'empty.txt');
});
test('hosted mount contains no file or password inputs in all locales',()=>{
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.textContent='';}
    append(...nodes){this.children.push(...nodes);}
    setAttribute(){}
    remove(){}
  }
  const doc={createElement:tag=>new Node(tag)};
  for(const lang of ['ru','en','uk']){
    const root=new Node('root');root.ownerDocument=doc;
    const controller=mountFiles(root,{lang});
    const all=node=>[node,...node.children.flatMap(all)];
    assert.equal(all(root).filter(node=>node.tagName==='input').length,0);
    assert.ok(all(root).some(node=>node.textContent.includes('127.0.0.1:8000/privacy.html')));
    controller.clear();controller.destroy();
  }
});
