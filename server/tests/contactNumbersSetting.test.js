const assert = require('assert');
const { normalizeContactNumbers } = require('../src/controllers/settingsController');

assert.deepStrictEqual(normalizeContactNumbers(['+91 98765 43210', '+1 (555) 123-4567']), { valid: true, numbers: ['919876543210', '15551234567'] });
assert.deepStrictEqual(normalizeContactNumbers(['+91 98765 43210', '919876543210', '  ']), { valid: true, numbers: ['919876543210'] });
assert.deepStrictEqual(normalizeContactNumbers([]), { valid: true, numbers: [] });
assert.deepStrictEqual(normalizeContactNumbers(undefined), { valid: true, numbers: [] });
assert.strictEqual(normalizeContactNumbers('919876543210').valid, false);
assert.strictEqual(normalizeContactNumbers(['12345']).valid, false);
assert.strictEqual(normalizeContactNumbers(['https://evil.example']).valid, false);
assert.strictEqual(normalizeContactNumbers([1, 2]).valid, false);
assert.strictEqual(normalizeContactNumbers(['9198765430001','9198765430002','9198765430003','9198765430004','9198765430005','9198765430006']).valid, false);
console.log('contactNumbersSetting tests passed');
