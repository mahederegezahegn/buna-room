/** Run with: npm test (uses node:assert; no test framework needed). */
import assert from 'node:assert/strict';
import { normalizeEthiopianPhone } from '../src/services/loyaltyStore';
import { computeCodeForBucket, parseScannedCode } from '../src/utils/qrToken';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('scan parser accepts a Stamp QR payload', () => {
  const r = parseScannedCode('BUNA:STAMP:ABC234', 'STAMP');
  assert.deepEqual(r, { valid: true, type: 'STAMP', code: 'ABC234' });
});

test('scan parser accepts a typed 6-character code with dashes and spaces', () => {
  const r = parseScannedCode(' ab-c 2 34 ', 'STAMP');
  assert.deepEqual(r, { valid: true, type: 'STAMP', code: 'ABC234' });
});

test('scan parser rejects a Spin QR when a Stamp is expected', () => {
  const r = parseScannedCode('BUNA:SPIN:ABC234', 'STAMP');
  assert.equal(r.valid, false);
});

test('scan parser rejects codes with characters outside the alphabet', () => {
  assert.equal(parseScannedCode('ABC0I1', 'STAMP').valid, false);
  assert.equal(parseScannedCode('ABC23', 'STAMP').valid, false);
});

test('code for a bucket is 6 characters from the allowed alphabet and stable', () => {
  const a = computeCodeForBucket('STAMP', 123456);
  assert.match(a, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(computeCodeForBucket('STAMP', 123456), a);
  assert.notEqual(computeCodeForBucket('SPIN', 123456), a);
});

test('phone normalization accepts local and +251 formats', () => {
  assert.equal(normalizeEthiopianPhone('0911 22 33 44').normalized, '0911223344');
  assert.equal(normalizeEthiopianPhone('+251 911 22 33 44').normalized, '0911223344');
  assert.equal(normalizeEthiopianPhone('911223344').normalized, '0911223344');
  assert.equal(normalizeEthiopianPhone('12345').valid, false);
});

console.log(`\n${passed} tests passed`);
