import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInstructorRevenueSplit,
  isPayoutEligible,
  validatePayoutSettlement,
} from './instructorPayoutEngine.ts';

test('instructor revenue split uses integer paise and preserves the full gross amount', () => {
  const split = calculateInstructorRevenueSplit(10001, 7000);
  assert.deepEqual(split, {
    grossPaise: 10001,
    platformFeePaise: 3001,
    instructorNetPaise: 7000,
    revenueShareBps: 7000,
  });
  assert.equal(split.platformFeePaise + split.instructorNetPaise, split.grossPaise);
});

test('revenue split rejects invalid amounts and out-of-range commission settings', () => {
  assert.throws(() => calculateInstructorRevenueSplit(-1, 7000));
  assert.throws(() => calculateInstructorRevenueSplit(100, 10001));
  assert.throws(() => calculateInstructorRevenueSplit(1.5, 7000));
});

test('payout eligibility requires a positive balance at or above the configured minimum', () => {
  assert.equal(isPayoutEligible(100000, 100000), true);
  assert.equal(isPayoutEligible(99999, 100000), false);
  assert.equal(isPayoutEligible(0, 100000), false);
  assert.equal(isPayoutEligible(Number.MAX_SAFE_INTEGER + 1, 1), false);
});

test('payout settlement rejects duplicate, mismatched and unreferenced settlements', () => {
  assert.equal(validatePayoutSettlement({
    payoutAmountPaise: 10000, ledgerAmountPaise: 10000, status: 'requested', reference: 'UTR123',
  }).valid, true);
  assert.equal(validatePayoutSettlement({
    payoutAmountPaise: 10000, ledgerAmountPaise: 9999, status: 'requested', reference: 'UTR123',
  }).valid, false);
  assert.equal(validatePayoutSettlement({
    payoutAmountPaise: 10000, ledgerAmountPaise: 10000, status: 'paid', reference: 'UTR123',
  }).valid, false);
  assert.equal(validatePayoutSettlement({
    payoutAmountPaise: 10000, ledgerAmountPaise: 10000, status: 'requested', reference: ' ',
  }).valid, false);
});
