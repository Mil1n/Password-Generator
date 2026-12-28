import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {MAX_HASH_BYTES,validFileSize,digestBytes,normalizeChecksum,compareChecksums} from './privacy-hash.js';
const subtle=webcrypto.subtle;
const hex256='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const hex512='ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f';
test('SHA-256 and SHA-512 known abc and empty vectors',async()=>{
 const abc=new TextEncoder().encode('abc');assert.equal(await digestBytes(abc,'SHA-256',subtle),hex256);assert.equal(await digestBytes(abc,'SHA-512',subtle),hex512);
 assert.equal(await digestBytes(new ArrayBuffer(0),'SHA-256',subtle),'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
 assert.equal(await digestBytes(new Uint8Array(0),'SHA-512',subtle),'cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e');
});
test('binary checksums do not alter original bytes and detect tampering',async()=>{
 const bytes=new Uint8Array([0,255,1,128,10,13]);const original=bytes.slice();for(const alg of ['SHA-256','SHA-512']){const expected=createHash(alg.toLowerCase().replace('-','')).update(bytes).digest('hex');const actual=await digestBytes(bytes,alg,subtle);assert.equal(actual,expected);assert.deepEqual(bytes,original);const tampered=bytes.slice();tampered[0]=1;assert.equal(compareChecksums(await digestBytes(tampered,alg,subtle),expected,alg),false);}
});
test('strict expected hex allows case and surrounding whitespace only',()=>{
 assert.equal(normalizeChecksum('  '+hex256.toUpperCase()+'\n','SHA-256'),hex256);assert.equal(compareChecksums(hex256,hex256.toUpperCase(),'SHA-256'),true);assert.equal(compareChecksums(hex256,'0'.repeat(64),'SHA-256'),false);
 for(const val of ['',hex256.slice(1),hex256+'0','x'.repeat(64),hex256.slice(0,32)+' '+hex256.slice(32),'0'.repeat(145),null])assert.equal(normalizeChecksum(val,'SHA-256'),null);assert.equal(normalizeChecksum(hex512,'SHA-256'),null);assert.equal(compareChecksums(hex256,'bad','SHA-256'),null);assert.throws(()=>normalizeChecksum(hex256,'MD5'));
});
test('size limit, unsupported types and unavailable crypto reject before digest',async()=>{
 for(const size of [0,1,MAX_HASH_BYTES])assert.equal(validFileSize(size),true);for(const size of [-1,1.5,Infinity,MAX_HASH_BYTES+1,'1'])assert.equal(validFileSize(size),false);
 let calls=0;const mock={digest(){calls++;throw Error('not called');}};await assert.rejects(digestBytes(new Uint8Array(MAX_HASH_BYTES+1),'SHA-256',mock));await assert.rejects(digestBytes('abc','SHA-256',mock));await assert.rejects(digestBytes(new Uint8Array(1),'SHA-1',mock));await assert.rejects(digestBytes(new Uint8Array(1),'SHA-256',null));assert.equal(calls,0);
});
