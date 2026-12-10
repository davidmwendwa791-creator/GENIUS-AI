/**
 * Notification feed.
 *
 * The feed is derived from state that already exists — payments, subscription
 * changes and security audit events — instead of invented demo entries. Every
 * item therefore describes something that genuinely happened to that user, and
 * nothing is emitted for a payment that has not been verified.
 */
import type {
  AppNotification,
  MpesaPayment,
  NotificationPreferences,
  SecurityAuditEvent,
} from '../src/types/genius.ts';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  payment: true,
  subscription: true,
  security: true,
  task: true,
  usage: true,
  system: true,
};

export function resolveNotificationPreferences(
  prefs?: Partial<NotificationPreferences> | null
): NotificationPreferences {
  return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(prefs || {}) };
}

function kes(amount: number): string {
  return `KSh ${amount.toLocaleString('en-KE')}`;
}

export interface NotificationFeedInput {
  payments: MpesaPayment[];
  securityEvents: SecurityAuditEvent[];
  userEmail: string;
}

export function buildNotificationFeed(
  userId: string,
  input: NotificationFeedInput,
  prefs: NotificationPreferences,
  limit = 50
): AppNotification[] {
  const items: AppNotification[] = [];

  for (const p of input.payments) {
    if (p.userId !== userId) continue;

    if (prefs.payment && p.status === 'pending_verification') {
      items.push({
        id: `payment-pending-${p.id}`,
        userId,
        category: 'payment',
        title: 'Payment awaiting verification',
        body: `${p.planName} · ${kes(p.amountKes)} · code ${p.mpesaCode}. Your plan does not change until this is verified.`,
        href: '#payments',
        read: false,
        createdAt: p.createdAt,
      });
    }

    if (p.status === 'verified') {
      if (prefs.payment) {
        items.push({
          id: `payment-verified-${p.id}`,
          userId,
          category: 'payment',
          title: 'Payment verified',
          body: `${p.planName} · ${kes(p.amountKes)} · receipt ${p.receiptNumber || 'pending'}.`,
          href: '#payments',
          read: false,
          createdAt: p.verifiedAt || p.createdAt,
        });
      }
      if (prefs.subscription) {
        items.push({
          id: `subscription-active-${p.id}`,
          userId,
          category: 'subscription',
          title: `${p.planName} is active`,
          body: `Your ${p.planName} membership was activated after your M-Pesa payment was verified.`,
          href: '#payments',
          read: false,
          createdAt: p.verifiedAt || p.createdAt,
        });
      }
    }

    if (prefs.payment && p.status === 'rejected') {
      items.push({
        id: `payment-rejected-${p.id}`,
        userId,
        category: 'payment',
        title: 'Payment could not be verified',
        body: p.adminNote
          ? `${p.planName} · ${kes(p.amountKes)}. ${p.adminNote}`
          : `${p.planName} · ${kes(p.amountKes)}. No plan was activated.`,
        href: '#payments',
        read: false,
        createdAt: p.verifiedAt || p.createdAt,
      });
    }

    if (prefs.payment && p.refundStatus === 'requested') {
      items.push({
        id: `refund-requested-${p.id}`,
        userId,
        category: 'payment',
        title: 'Refund request received',
        body: `Your refund request for ${p.planName} is under review. No money has been returned yet.`,
        href: '#payments',
        read: false,
        createdAt: p.refundRequestedAt || p.createdAt,
      });
    }

    if (prefs.payment && p.refundStatus === 'completed') {
      items.push({
        id: `refund-completed-${p.id}`,
        userId,
        category: 'payment',
        title: 'Refund completed',
        body: `The ${kes(p.amountKes)} refund for ${p.planName} was processed on the M-Pesa number used to pay.`,
        href: '#payments',
        read: false,
        createdAt: p.refundRequestedAt || p.createdAt,
      });
    }
  }

  if (prefs.security) {
    for (const event of input.securityEvents) {
      if (input.userEmail && event.actorEmail && event.actorEmail !== input.userEmail) continue;
      items.push({
        id: `security-${event.id}`,
        userId,
        category: 'security',
        title: 'Security activity on your account',
        body: event.detail,
        href: '#account',
        read: false,
        createdAt: event.createdAt,
      });
    }
  }

  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}

/** Unread = anything created after the user last marked the feed as read. */
export function countUnread(feed: AppNotification[], readAt?: string | null): number {
  if (!readAt) return feed.length;
  return feed.filter((n) => n.createdAt > readAt).length;
}

export function applyReadState(feed: AppNotification[], readAt?: string | null): AppNotification[] {
  if (!readAt) return feed;
  return feed.map((n) => ({ ...n, read: n.createdAt <= readAt }));
}
