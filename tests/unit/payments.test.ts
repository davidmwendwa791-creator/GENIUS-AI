/**
 * Automated QA — Kenyan phone handling and M-Pesa payment decisions.
 * Run with: npm run test:unit
 *
 * These tests cover the money-critical rules without needing Safaricom,
 * network access or a running server, so they can run on every change.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatKenyanPhone,
  maskPhone,
  normalizeKenyanPhone,
  samePhoneNumber,
  validateKenyanPhone,
} from '../../server/phone.ts';
import {
  darajaPassword,
  darajaTimestamp,
  decideStkCallback,
  describePaymentStatus,
  findPaymentByCode,
  findPendingPaymentForPlan,
  isPlanPayable,
  nextReceiptNumber,
  readCallbackAmount,
  readCallbackReceipt,
  type PaymentLike,
} from '../../server/payments.ts';

const SAFARICOM = '254712345678';

function payment(overrides: Partial<PaymentLike> = {}): PaymentLike {
  return {
    id: 'pay_test_1',
    userId: 'usr_1',
    planId: 'starter',
    amountKes: 150,
    mpesaCode: 'STK-PENDING',
    status: 'pending_verification',
    checkoutRequestId: 'ws_CO_123',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function successCallback(amount: number | string = 150, receipt = 'UBK74M92PQ') {
  return {
    CheckoutRequestID: 'ws_CO_123',
    ResultCode: 0,
    ResultDesc: 'The service request is processed successfully.',
    CallbackMetadata: {
      Item: [
        { Name: 'Amount', Value: amount },
        { Name: 'MpesaReceiptNumber', Value: receipt },
        { Name: 'PhoneNumber', Value: 254712345678 },
      ],
    },
  };
}

test('normalizes every Kenyan format customers actually type', () => {
  const expected = SAFARICOM;
  for (const input of [
    '0712345678',
    '0712 345 678',
    '712345678',
    '254712345678',
    '+254712345678',
    '+254 712 345 678',
    '00254712345678',
    '+254 (0) 712 345 678',
    '254-712-345678',
  ]) {
    assert.equal(normalizeKenyanPhone(input), expected, `failed for ${input}`);
  }
});

test('normalizes Airtel/Telkom style 01x numbers too', () => {
  assert.equal(normalizeKenyanPhone('0110123456'), '254110123456');
  assert.equal(normalizeKenyanPhone('+254 101 234 567'), '254101234567');
});

test('validateKenyanPhone accepts good numbers and returns display + masked forms', () => {
  const result = validateKenyanPhone('0712 345 678');
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.msisdn, SAFARICOM);
  assert.equal(result.e164, '+254712345678');
  assert.equal(result.display, '+254 712 345 678');
  assert.equal(result.masked, '+254 712 ••• 678');
  // The masked form must not leak the full number.
  assert.ok(!result.masked.includes('345678'));
});

test('validateKenyanPhone rejects empty, alphabetic, too long and non-mobile numbers', () => {
  for (const bad of ['', '   ', 'call me', '0712345', '2547123456789', '0700123456', '1234567890123456']) {
    const result = validateKenyanPhone(bad);
    assert.equal(result.ok, false, `expected rejection for "${bad}"`);
    if (!result.ok) assert.ok(result.reason.length > 10);
  }
});

test('format and mask helpers are safe for malformed input', () => {
  assert.equal(formatKenyanPhone(''), '');
  assert.equal(formatKenyanPhone('12345'), '+12345');
  assert.equal(maskPhone('12345'), '•••');
  assert.ok(samePhoneNumber('0712345678', '+254 712 345 678'));
  assert.equal(samePhoneNumber('0712345678', '0722000000'), false);
});

test('a successful callback with the right amount verifies the payment', () => {
  const decision = decideStkCallback(payment(), successCallback());
  assert.equal(decision.action, 'verify');
  if (decision.action !== 'verify') return;
  assert.equal(decision.receipt, 'UBK74M92PQ');
  assert.equal(decision.amountKes, 150);
});

test('overpayment still verifies (customer paid more than required)', () => {
  const decision = decideStkCallback(payment(), successCallback(200));
  assert.equal(decision.action, 'verify');
});

test('an underpayment is rejected and no plan is granted', () => {
  const decision = decideStkCallback(payment(), successCallback(50));
  assert.equal(decision.action, 'reject');
  if (decision.action !== 'reject') return;
  assert.equal(decision.reason, 'amount_mismatch');
  assert.match(decision.note, /no plan was activated/i);
});

test('a callback without a verifiable amount fails closed', () => {
  const decision = decideStkCallback(payment(), {
    CheckoutRequestID: 'ws_CO_123',
    ResultCode: 0,
    ResultDesc: 'Success',
  });
  assert.equal(decision.action, 'reject');
  if (decision.action !== 'reject') return;
  assert.equal(decision.reason, 'amount_missing');
});

test('cancelled or timed-out requests are rejected, never verified', () => {
  for (const [code, desc] of [
    [1032, 'Request cancelled by user'],
    [1037, 'Timeout'],
    [1, 'Insufficient balance'],
  ] as const) {
    const decision = decideStkCallback(payment(), {
      CheckoutRequestID: 'ws_CO_123',
      ResultCode: code,
      ResultDesc: desc,
    });
    assert.equal(decision.action, 'reject');
    if (decision.action === 'reject') assert.equal(decision.note, desc);
  }
});

test('repeated callbacks are idempotent', () => {
  const verified = decideStkCallback(payment({ status: 'verified' }), successCallback());
  assert.deepEqual(verified, { action: 'ignore', reason: 'already_processed' });
  const rejected = decideStkCallback(payment({ status: 'rejected' }), successCallback());
  assert.deepEqual(rejected, { action: 'ignore', reason: 'already_processed' });
});

test('unknown CheckoutRequestID is ignored, not trusted', () => {
  assert.deepEqual(decideStkCallback(undefined, successCallback()), {
    action: 'ignore',
    reason: 'unknown_transaction',
  });
});

test('callback metadata parsing tolerates string amounts and bad receipts', () => {
  assert.equal(readCallbackAmount(successCallback('150')), 150);
  assert.equal(readCallbackAmount(successCallback('not-a-number')), null);
  assert.equal(readCallbackReceipt(successCallback(150, 'bad receipt!')), null);
  assert.equal(readCallbackReceipt(successCallback(150, 'ubk74m92pq')), 'UBK74M92PQ');
});

test('duplicate transaction codes are detected case-insensitively', () => {
  const payments = [payment({ mpesaCode: 'UBK74M92PQ', status: 'verified' })];
  assert.ok(findPaymentByCode(payments, 'ubk74m92pq'));
  assert.equal(findPaymentByCode(payments, 'XXXX000000'), undefined);
  assert.equal(findPaymentByCode(payments, ''), undefined);
});

test('a second charge is blocked while one is still pending for the same plan', () => {
  const now = Date.now();
  const pending = payment({ createdAt: new Date(now - 60_000).toISOString() });
  assert.ok(findPendingPaymentForPlan([pending], 'usr_1', 'starter', now));
  // A different plan is allowed.
  assert.equal(findPendingPaymentForPlan([pending], 'usr_1', 'plus', now), undefined);
  // Another customer is never affected.
  assert.equal(findPendingPaymentForPlan([pending], 'usr_2', 'starter', now), undefined);
  // An old attempt no longer blocks a retry.
  assert.equal(findPendingPaymentForPlan([pending], 'usr_1', 'starter', now + 10 * 60_000), undefined);
});

test('receipt numbers are sequential and unique', () => {
  const year = new Date().getFullYear();
  assert.equal(nextReceiptNumber([], year), `GAI-${year}-00001`);
  const existing = [
    { receiptNumber: `GAI-${year}-00001` },
    { receiptNumber: `GAI-${year}-00007` },
    { receiptNumber: null },
    { receiptNumber: 'GAI-2020-00099' },
  ];
  assert.equal(nextReceiptNumber(existing, year), `GAI-${year}-00008`);
});

test('Daraja timestamp and password follow the documented formats', () => {
  const stamp = darajaTimestamp(new Date(2026, 0, 5, 9, 8, 7));
  assert.equal(stamp, '20260105090807');
  assert.equal(stamp.length, 14);
  const password = darajaPassword('174379', 'passkey', stamp);
  assert.equal(password, Buffer.from('174379passkey20260105090807').toString('base64'));
});

test('plans without a positive KES price cannot be sold via M-Pesa', () => {
  assert.equal(isPlanPayable({ monthlyPriceKes: 150, isActive: true }), true);
  assert.equal(isPlanPayable({ monthlyPriceKes: 0, isActive: true }), false);
  assert.equal(isPlanPayable({ monthlyPriceKes: null, isActive: true }), false);
  assert.equal(isPlanPayable({ monthlyPriceKes: 150, isActive: false }), false);
});

test('payment status wording never claims money moved without verification', () => {
  assert.match(describePaymentStatus('verified'), /Paid/);
  assert.match(describePaymentStatus('pending_verification'), /Waiting/);
  assert.match(describePaymentStatus('rejected'), /no charge/i);
});
