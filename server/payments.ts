/**
 * M-Pesa payment decision logic.
 *
 * Everything in this module is pure so the automated QA suite can prove the
 * money-critical rules without touching Safaricom, the network or the database:
 *  - a payment is only ever verified from a callback that reports the paid
 *    amount (fail closed when the amount is missing),
 *  - underpayments are rejected rather than granting a plan,
 *  - repeated callbacks are idempotent,
 *  - duplicate transaction codes and in-flight duplicate charges are refused.
 */

export interface StkCallbackItem {
  Name?: string;
  Value?: string | number;
}

export interface StkCallbackPayload {
  CheckoutRequestID?: string;
  ResultCode?: number;
  ResultDesc?: string;
  CallbackMetadata?: { Item?: StkCallbackItem[] };
}

export interface PaymentLike {
  id: string;
  userId: string;
  planId: string;
  amountKes: number;
  mpesaCode: string;
  status: 'pending_verification' | 'verified' | 'rejected';
  checkoutRequestId?: string;
  createdAt: string;
}

export const PENDING_PAYMENT_WINDOW_MS = 5 * 60 * 1000;

export type CallbackDecision =
  | { action: 'ignore'; reason: 'unknown_transaction' | 'already_processed' }
  | { action: 'reject'; reason: string; note: string }
  | { action: 'verify'; receipt: string | null; amountKes: number; note: string };

function readItems(payload: StkCallbackPayload): StkCallbackItem[] {
  return payload?.CallbackMetadata?.Item ?? [];
}

/** Reads the amount Safaricom actually collected, or null when absent/invalid. */
export function readCallbackAmount(payload: StkCallbackPayload): number | null {
  const item = readItems(payload).find((i) => i.Name === 'Amount');
  if (!item || item.Value === undefined || item.Value === null || item.Value === '') return null;
  const amount = typeof item.Value === 'number' ? item.Value : Number(String(item.Value));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** Reads the M-Pesa receipt (transaction confirmation code), if provided. */
export function readCallbackReceipt(payload: StkCallbackPayload): string | null {
  const item = readItems(payload).find((i) => i.Name === 'MpesaReceiptNumber');
  const value = item?.Value;
  if (value === undefined || value === null) return null;
  const receipt = String(value).trim().toUpperCase();
  return /^[A-Z0-9]{6,16}$/.test(receipt) ? receipt : null;
}

/**
 * Decides what a Daraja callback means for a stored payment.
 * `payment` is the record matched by CheckoutRequestID (undefined when unknown).
 */
export function decideStkCallback(
  payment: PaymentLike | undefined,
  payload: StkCallbackPayload
): CallbackDecision {
  if (!payment) return { action: 'ignore', reason: 'unknown_transaction' };

  // Idempotency: Safaricom retries callbacks; never re-grant a plan twice.
  if (payment.status !== 'pending_verification') {
    return { action: 'ignore', reason: 'already_processed' };
  }

  if (payload.ResultCode !== 0) {
    return {
      action: 'reject',
      reason: 'customer_not_completed',
      note:
        payload.ResultDesc ||
        'The M-Pesa request was cancelled, timed out or failed on the customer handset.',
    };
  }

  const amountKes = readCallbackAmount(payload);
  if (amountKes === null) {
    return {
      action: 'reject',
      reason: 'amount_missing',
      note: 'Callback did not include a verifiable amount. Held for manual reconciliation — no plan was activated.',
    };
  }

  if (amountKes + 0.001 < payment.amountKes) {
    return {
      action: 'reject',
      reason: 'amount_mismatch',
      note: `Customer paid KES ${amountKes} but KES ${payment.amountKes} was required. Held for reconciliation — no plan was activated.`,
    };
  }

  return {
    action: 'verify',
    receipt: readCallbackReceipt(payload),
    amountKes,
    note: 'Verified against the Safaricom Daraja callback amount.',
  };
}

/** Finds an existing payment that already claimed this transaction code. */
export function findPaymentByCode<T extends PaymentLike>(
  payments: T[],
  code: string
): T | undefined {
  const clean = String(code ?? '').trim().toUpperCase();
  if (!clean) return undefined;
  return payments.find((p) => String(p.mpesaCode ?? '').toUpperCase() === clean);
}

/**
 * Blocks a second charge while an identical request is still waiting for the
 * customer to enter their PIN, which is the usual cause of double billing.
 */
export function findPendingPaymentForPlan<T extends PaymentLike>(
  payments: T[],
  userId: string,
  planId: string,
  nowMs: number = Date.now(),
  windowMs: number = PENDING_PAYMENT_WINDOW_MS
): T | undefined {
  return payments.find((p) => {
    if (p.userId !== userId || p.planId !== planId) return false;
    if (p.status !== 'pending_verification') return false;
    const createdAt = Date.parse(p.createdAt);
    if (!Number.isFinite(createdAt)) return true;
    return nowMs - createdAt < windowMs;
  });
}

/** Sequential, human-readable receipt number that never collides. */
export function nextReceiptNumber(
  payments: Array<{ receiptNumber?: string | null }>,
  year: number = new Date().getFullYear()
): string {
  const prefix = `GAI-${year}-`;
  let highest = 0;
  for (const payment of payments) {
    const value = payment.receiptNumber;
    if (typeof value !== 'string' || !value.startsWith(prefix)) continue;
    const sequence = Number.parseInt(value.slice(prefix.length), 10);
    if (Number.isFinite(sequence) && sequence > highest) highest = sequence;
  }
  return `${prefix}${String(highest + 1).padStart(5, '0')}`;
}

/** Daraja timestamp format: yyyyMMddHHmmss in local (EAT) terms. */
export function darajaTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** Daraja STK password = base64(BusinessShortCode + Passkey + Timestamp). */
export function darajaPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

/** A plan can only be sold through M-Pesa when it has a positive KES price. */
export function isPlanPayable(plan: { monthlyPriceKes?: number | null; isActive?: boolean }): boolean {
  return Boolean(plan?.isActive) && typeof plan.monthlyPriceKes === 'number' && plan.monthlyPriceKes > 0;
}

/** Customer-facing wording for a stored payment status. */
export function describePaymentStatus(status: PaymentLike['status']): string {
  if (status === 'verified') return 'Paid — plan activated';
  if (status === 'rejected') return 'Not completed — no charge was applied';
  return 'Waiting for M-Pesa confirmation';
}
