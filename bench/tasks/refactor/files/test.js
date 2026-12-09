const assert = require('assert');
const m = require('./money');
assert.strictEqual(m.formatUSD(1234.5), '$1,234.50');
assert.strictEqual(m.formatEUR(0.1), '€0.10');
assert.strictEqual(m.formatMoney(1000000, '£'), '£1,000,000.00');
console.log('ok');
