const assert = require('assert');
const s = require('./str');
assert.strictEqual(s.capitalize('abc'), 'Abc');
assert.strictEqual(s.slugify('  Hello, World!  '), 'hello-world');
assert.strictEqual(s.slugify('Déjà vu -- 2026'), 'd-j-vu-2026');
assert.strictEqual(s.slugify('---a---'), 'a');
console.log('ok');
