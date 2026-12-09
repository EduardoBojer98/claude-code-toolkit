cat > validate.test.js <<'J'
const assert = require('node:assert');
const { isEmail } = require('./validate');
assert.ok(isEmail('a@b.co'));
assert.ok(!isEmail('no-at.com'));
assert.ok(!isEmail('a b@c.com'));
console.log('ok');
J
