import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  applyReadState,
  buildNotificationFeed,
  countUnread,
  resolveNotificationPreferences,
} from '../../server/notifications.ts';
import type { MpesaPayment, SecurityAuditEvent } from '../../src/types/genius.ts';

const USER_ID = 'user-1';
const USER_EMAIL = 'customer@example.com';

function payment(overrides: Partial<MpesaPayment> = {}): MpesaPayment {
  return {
    id: 'pay-1',
    userId: USER_ID,
    userName: 'Customer One',
    userEmail: USER_EMAIL,
    planId: 'plus',
    planName: 'Genius Plus',
    amountKes: 1500,
    phoneNumber: '254712345678',
    mpesaCode: 'SJK4LM9XQ1',
    method: 'manual_code',
    status: 'pending_verification',
    receiptNumber: null,
    adminNote: '',
    verifiedBy: null,
    createdAt: '2026-12-10T10:00:00.000Z',
    verifiedAt: null,
    refundStatus: 'none',
    ...overrides,
  } as MpesaPayment;
}

function securityEvent(overrides: Partial<SecurityAuditEvent> = {}): SecurityAuditEvent {
  return {
    id: 'evt-1',
    type: 'login',
    actorEmail: USER_EMAIL,
    detail: 'New sign-in from Nairobi.',
    createdAt: '2026-12-10T09:00:00.000Z',
    ...overrides,
  };
}

function feed(payments: MpesaPayment[], events: SecurityAuditEvent[] = [], prefs = DEFAULT_NOTIFICATION_PREFERENCES) {
  return buildNotificationFeed(
    USER_ID,
    { payments, securityEvents: events, userEmail: USER_EMAIL },
    prefs
  );
}

test('pending payment produces one honest payment notice and no membership claim', () => {
  const items = feed([payment()]);
  assert.equal(items.length, 1);
  assert.equal(items[0].category, 'payment');
  assert.match(items[0].body, /does not change until this is verified/);
  assert.ok(!items.some((n) => n.category === 'subscription'));
});

test('verified payment produces a receipt notice plus a membership notice', () => {
  const items = feed([
    payment({ status: 'verified', verifiedAt: '2026-12-10T10:05:00.000Z', receiptNumber: 'SJK4LM9XQ1' }),
  ]);
  assert.equal(items.length, 2);
  const paymentNotice = items.find((n) => n.category === 'payment');
  const membership = items.find((n) => n.category === 'subscription');
  assert.ok(paymentNotice && membership);
  assert.match(paymentNotice!.body, /receipt SJK4LM9XQ1/);
  assert.match(membership!.title, /Genius Plus is active/);
});

test('rejected payment never announces an active plan', () => {
  const items = feed([payment({ status: 'rejected', adminNote: 'Code not found on statement.' })]);
  assert.ok(!items.some((n) => n.category === 'subscription'));
  const notice = items.find((n) => n.category === 'payment');
  assert.ok(notice);
  assert.match(notice!.body, /Code not found on statement/);
});

test('refund requests surface as their own payment notice', () => {
  const items = feed([
    payment({
      status: 'verified',
      refundStatus: 'requested',
      refundRequestedAt: '2026-12-11T08:00:00.000Z',
    }),
  ]);
  const refund = items.find((n) => n.id.startsWith('refund-requested'));
  assert.ok(refund);
  assert.match(refund!.body, /No money has been returned yet/);
});

test("another user's payments and security events never appear in the feed", () => {
  const items = feed(
    [payment({ id: 'pay-2', userId: 'user-2', userEmail: 'other@example.com' })],
    [securityEvent({ actorEmail: 'other@example.com' })]
  );
  assert.equal(items.length, 0);
});

test('disabled categories are filtered out but enabled ones remain', () => {
  const prefs = resolveNotificationPreferences({ payment: false });
  const items = feed([payment({ status: 'verified', verifiedAt: '2026-12-10T10:05:00.000Z' })], [], prefs);
  assert.equal(items.length, 1);
  assert.equal(items[0].category, 'subscription');
});

test('preferences default to all enabled and merge partial overrides', () => {
  assert.deepEqual(resolveNotificationPreferences(null), DEFAULT_NOTIFICATION_PREFERENCES);
  const merged = resolveNotificationPreferences({ security: false });
  assert.equal(merged.security, false);
  assert.equal(merged.payment, true);
});

test('unread counting and read state follow the last read timestamp', () => {
  const items = feed([
    payment({ id: 'a', createdAt: '2026-12-10T10:00:00.000Z' }),
    payment({ id: 'b', createdAt: '2026-12-10T12:00:00.000Z' }),
  ]);
  assert.equal(countUnread(items, null), 2);
  assert.equal(countUnread(items, '2026-12-10T11:00:00.000Z'), 1);
  const read = applyReadState(items, '2026-12-10T11:00:00.000Z');
  assert.equal(read.filter((n) => n.read).length, 1);
});

test('feed is newest first and bounded by the requested limit', () => {
  const items = feed([
    payment({ id: 'old', createdAt: '2026-12-01T10:00:00.000Z' }),
    payment({ id: 'new', createdAt: '2026-12-09T10:00:00.000Z' }),
  ]);
  assert.equal(items[0].createdAt, '2026-12-09T10:00:00.000Z');
  const limited = buildNotificationFeed(
    USER_ID,
    { payments: [payment(), payment({ id: 'pay-3' })], securityEvents: [], userEmail: USER_EMAIL },
    DEFAULT_NOTIFICATION_PREFERENCES,
    1
  );
  assert.equal(limited.length, 1);
});
