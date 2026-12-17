import test from 'node:test';
import assert from 'node:assert/strict';
import { HistoryStore, VAULT_KEY, LEGACY_KEY } from './vault.js';

function fakeStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
}

test('disabled and memory histories never persist, and memory is limited to 10 distinct entries', async () => {
  const storage = fakeStorage();
  const store = new HistoryStore(storage);
  await store.remember('ignored');
  assert.deepEqual(store.entries, []);
  store.useMemory();
  await Promise.all(Array.from({ length: 12 }, (_, i) => store.remember('demo-' + i)));
  await store.remember('demo-10');
  assert.equal(store.entries.length, 10);
  assert.equal(store.entries[0].value, 'demo-10');
  assert.equal(new Set(store.entries.map(entry => entry.value)).size, 10);
  assert.ok(!store.exists);
  store.lock();
  assert.deepEqual(store.entries, []);
});

test('legacy history moves only on explicit request', () => {
  const storage = fakeStorage();
  storage.setItem(LEGACY_KEY, JSON.stringify([{ value: 'sample', time: 'today' }]));
  const store = new HistoryStore(storage);
  assert.equal(store.mode, 'off');
  assert.ok(storage.getItem(LEGACY_KEY));
  store.moveLegacy();
  assert.equal(store.entries[0].value, 'sample');
  assert.equal(storage.getItem(LEGACY_KEY), null);
  assert.equal(store.mode, 'memory');
});

test('encrypted history reopens, rotates IVs, rejects bad keys and detects tampering', async () => {
  const storage = fakeStorage();
  const store = new HistoryStore(storage);
  const master = 'a test master only';
  await assert.rejects(store.unlock('short', true), /shortMaster/);
  await store.unlock(master, true);
  const iv = JSON.parse(storage.getItem(VAULT_KEY)).iv;
  await store.remember('example-cleartext');
  const snapshot = storage.getItem(VAULT_KEY);
  assert.notEqual(iv, JSON.parse(snapshot).iv);
  assert.ok(!snapshot.includes(master) && !snapshot.includes('example-cleartext'));
  store.lock();
  assert.equal(store.entries.length, 0);
  await assert.rejects(store.unlock(master + 'wrong'));
  assert.equal(storage.getItem(VAULT_KEY), snapshot);
  await store.unlock(master);
  assert.equal(store.entries[0].value, 'example-cleartext');
  const record = JSON.parse(snapshot);
  record.data = (record.data[0] === 'A' ? 'B' : 'A') + record.data.slice(1);
  storage.setItem(VAULT_KEY, JSON.stringify(record));
  await assert.rejects(store.remember('new'), /vaultChanged/);
  assert.equal(store.mode, 'off');
  await assert.rejects(store.unlock(master));
  store.deleteVault();
  assert.ok(!store.exists);
});

test('locking while key derivation runs cancels the unlock', async () => {
  const store = new HistoryStore(fakeStorage());
  const pending = store.unlock('a test master only', true);
  store.lock();
  await assert.rejects(pending, /vaultChanged/);
  assert.equal(store.mode, 'off');
  assert.ok(!store.exists);
});
