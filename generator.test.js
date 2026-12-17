import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULTS, DEFAULT_CHARS, WORD_LISTS, AMBIGUOUS, buildPool,
  createGenerator, generatePin, inspectPassword, randomInt, readSettings
} from './core.js';
import { parseRules } from './rules.js';

test('all nonempty class combinations respect exclusions and ignore disabled minimums', () => {
  const keys = Object.keys(DEFAULT_CHARS);
  for (let mask = 1; mask < 16; mask++) {
    for (const excludeAmbiguous of [false, true]) {
      const flags = Object.fromEntries(keys.map((key, i) => [key, Boolean(mask & (1 << i))]));
      const settings = { ...DEFAULTS, ...flags, excludeAmbiguous, minNumbers: 3, minSymbols: 2 };
      const alphabet = keys.filter(k => flags[k]).map(k => DEFAULT_CHARS[k]).join('');
      const allowed = [...alphabet].filter(c => !(excludeAmbiguous && AMBIGUOUS.includes(c)));
      assert.equal(buildPool(settings), allowed.join(''));
      const space = createGenerator(settings);
      for (let i = 0; i < 10; i++) {
        const pw = space.generate();
        assert.equal(pw.length, settings.length);
        assert.ok([...pw].every(c => allowed.includes(c)));
        for (const k of keys) {
          const count = [...pw].filter(c => DEFAULT_CHARS[k].includes(c)).length;
          if (!flags[k]) assert.equal(count, 0);
          else assert.ok(count >= ({ numbers: 3, symbols: 2 }[k] || 1));
        }
      }
    }
  }
});

test('symbol alphabets are deduplicated and never overlap with alphanumerics', () => {
  const single = { ...DEFAULTS, upper: false, lower: false, numbers: false, customSymbols: '##' };
  const space = createGenerator(single);
  assert.equal(space.entropy, 0);
  assert.equal(space.generate(), '#'.repeat(20));
  for (const bad of ['', 'a', '0', ' ', '🗝']) {
    assert.throws(() => createGenerator({ ...single, customSymbols: bad }), /invalidSymbols/);
  }
  assert.throws(() => createGenerator({ ...single, symbols: false }), /emptyPool/);
});

test('each 12-bit index produces one distinct 12-character binary string', () => {
  const space = createGenerator({
    ...DEFAULTS, upper: false, lower: false, numbers: false, length: 12, customSymbols: '!@'
  });
  assert.equal(space.entropy, 12);
  const passwords = new Set();
  for (let i = 0; i < 4096; i++) passwords.add(space.generate(() => i));
  assert.equal(passwords.size, 4096);
  assert.ok(passwords.has('!'.repeat(12)));
  assert.ok(passwords.has('@'.repeat(12)));
});

test('entropy counts constrained strings, including exact minimums', () => {
  const space = createGenerator({
    ...DEFAULTS, length: 12, upper: false, lower: false, minNumbers: 4, minSymbols: 8, customSymbols: '#'
  });
  assert.equal(space.entropy, Math.floor(Math.log2(495 * 10 ** 4))); // choose(12, 4)
  assert.equal(space.generate().match(/#/g).length, 8);
  assert.equal(createGenerator({ ...DEFAULTS, length: 16, excludeAmbiguous: true,
    numbers: false, symbols: false, upper: false }).entropy, 74);
  assert.throws(() => createGenerator({ ...DEFAULTS, length: 12, minNumbers: 6, minSymbols: 6 }), /incompatible/);
});

test('random rejection and Web Crypto failure do not silently fall back', () => {
  const source = [0xffffffff, 42];
  assert.equal(randomInt(10, { getRandomValues: arr => { arr[0] = source.shift(); } }), 2);
  assert.throws(() => randomInt(10, {}), /crypto/);
  for (const n of [0, -1, 1.2, 2 ** 32 + 1]) assert.throws(() => randomInt(n), RangeError);
});

test('PINs retain leading zeros and respect bounds', () => {
  assert.equal(generatePin(4, () => 0), '0000');
  assert.match(generatePin(12), /^\d{12}$/);
  for (const n of [3, 5.5, 13]) assert.throws(() => generatePin(n), RangeError);
});

test('both Diceware lists have 7776 distinct words and unambiguous separators', () => {
  for (const [wordList, words] of Object.entries(WORD_LISTS)) {
    assert.equal(words.length, 7776);
    assert.equal(new Set(words.map(w => w.toUpperCase())).size, 7776);
    assert.ok(words.every(w => (wordList === 'ru' ? /^[а-яё]+$/ : /^[a-z]+$/).test(w)));
    const space = createGenerator({ ...DEFAULTS, wordList, mode: 'passphrase' });
    assert.equal(space.entropy, 88);
  }
});

test('smart input handles the examples, conjunctions and trailing delimiters', () => {
  for (const query of [
    '20 символов, минимум 3 цифры, без похожих букв, из специальных символов только ! и @',
    '20 characters, at least 3 digits, no similar letters, symbols only ! and @',
    '20 символів, мінімум 3 цифри, без схожих літер, спецсимволи лише ! та @'
  ]) {
    assert.deepEqual(parseRules(query), { ...DEFAULTS, customSymbols: '!@', minNumbers: 3, excludeAmbiguous: true });
  }
  assert.equal(parseRules('16 символов, спецсимволы только !@#, минимум 2 цифры').customSymbols, '!@#');
  for (const query of ['24 символа без цифр и спецсимволов', '24 characters, no digits or symbols']) {
    assert.match(createGenerator(parseRules(query)).generate(), /^[A-Za-z]{24}$/);
  }
});

test('unrecognized, conflicting and impossible rules do not produce passwords', () => {
  for (const query of ['', '12 символов, минимум 8 цифр, минимум 8 спецсимволов',
    'без цифр, минимум 2 цифры', '20 символов без эмодзи', '16 symbols', 'длина 1000']) {
    assert.throws(() => parseRules(query));
  }
});

test('imports are typed and never import history, keys or unknown properties', () => {
  assert.deepEqual(readSettings({ ...DEFAULTS, history: ['x'], master: 'x' }), DEFAULTS);
  for (const input of [null, {}, { mode: 'bad' }, { length: '30' }, { length: 200 }, { wordCount: -1 },
    { minNumbers: 100 }, { symbols: 'false' }, { customSymbols: 'A!' }]) {
    assert.throws(() => readSettings(input));
  }
});

test('personal password checks flag patterns without promising entropy', () => {
  for (const value of ['Пароль12345!', 'abcdabcdabcdabcdabcd', 'QWERTY-abc-25803']) {
    assert.equal(inspectPassword(value).strength, 'weak');
    assert.ok(!('entropy' in inspectPassword(value)));
  }
});
