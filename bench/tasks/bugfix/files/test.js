const assert = require('assert');
const { total } = require('./cart');
assert.strictEqual(total([{ price: 10, qty: 2 }, { price: 5, qty: 1 }], 0), 25);
assert.strictEqual(total([{ price: 100, qty: 1 }], 10), 90);
console.log('ok');
