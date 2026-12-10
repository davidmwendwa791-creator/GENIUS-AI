/**
 * Kenyan phone number handling.
 *
 * Pure, side-effect free helpers shared by the payment routes, account settings
 * and the automated QA suite. Kenyan mobile numbers are stored in MSISDN form
 * (2547XXXXXXXX / 2541XXXXXXXX) because that is exactly what Safaricom Daraja
 * expects for `PhoneNumber` / `PartyA`.
 */

export const KENYAN_MOBILE_MSISDN = /^254(7\d{8}|1[01]\d{7})$/;

export interface KenyanPhoneValid {
  ok: true;
  /** 254712345678 — the form Daraja requires. */
  msisdn: string;
  /** +254712345678 — the form stored on user records. */
  e164: string;
  /** +254 712 345 678 — for display. */
  display: string;
  /** +254 712 ••• 678 — safe to show in logs and receipts. */
  masked: string;
}

export interface KenyanPhoneInvalid {
  ok: false;
  reason: string;
}

export type KenyanPhoneCheck = KenyanPhoneValid | KenyanPhoneInvalid;

/**
 * Accepts the formats Kenyan customers actually type:
 *   0712345678 · 712345678 · 254712345678 · +254712345678 · 00254712345678
 *   07 1234 5678 · +254 (0) 712 345 678 · 254-712-345678
 * Returns an MSISDN (254…), or the bare digits when the input cannot be mapped.
 */
export function normalizeKenyanPhone(input: string): string {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (!digits) return '';

  let local = digits;
  // International access prefix: 00254712345678
  if (local.startsWith('00')) local = local.slice(2);
  // "+254 (0) 712 345 678" leaves a stray trunk zero after the country code.
  if (local.startsWith('2540')) local = `254${local.slice(4)}`;
  if (local.startsWith('254')) return local;
  // National trunk prefix: 0712345678
  if (local.startsWith('0')) local = local.slice(1);
  // Local subscriber number: 712345678 / 101234567
  if (local.length === 9 && (local.startsWith('7') || local.startsWith('1'))) {
    return `254${local}`;
  }
  return digits;
}

/** Formats a 254… MSISDN (or E.164) as "+254 712 345 678". */
export function formatKenyanPhone(msisdn: string): string {
  const digits = String(msisdn ?? '').replace(/\D/g, '');
  const national = digits.startsWith('254') ? digits.slice(3) : digits;
  if (national.length !== 9) return digits ? `+${digits}` : '';
  return `+254 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
}

/** Masks the middle of a number: "+254 712 ••• 678". */
export function maskPhone(msisdn: string): string {
  const digits = String(msisdn ?? '').replace(/\D/g, '');
  const national = digits.startsWith('254') ? digits.slice(3) : digits;
  if (national.length !== 9) return '•••';
  return `+254 ${national.slice(0, 3)} ••• ${national.slice(6)}`;
}

/**
 * Validates a Kenyan mobile number before any payment is requested, so a
 * customer never reaches Safaricom with a number that cannot be charged.
 */
export function validateKenyanPhone(input: string): KenyanPhoneCheck {
  const raw = String(input ?? '').trim();
  if (!raw) {
    return { ok: false, reason: 'Enter the M-Pesa phone number to charge.' };
  }
  if (/[a-z]/i.test(raw)) {
    return { ok: false, reason: 'A phone number cannot contain letters.' };
  }
  if (raw.replace(/\D/g, '').length > 15) {
    return { ok: false, reason: 'That number is too long to be a Kenyan mobile number.' };
  }

  const msisdn = normalizeKenyanPhone(raw);
  if (!KENYAN_MOBILE_MSISDN.test(msisdn)) {
    return {
      ok: false,
      reason: 'Enter a valid Kenyan mobile number, for example 0712 345 678 or +254 712 345 678.',
    };
  }

  return {
    ok: true,
    msisdn,
    e164: `+${msisdn}`,
    display: formatKenyanPhone(msisdn),
    masked: maskPhone(msisdn),
  };
}

/** Keeps only the local part so two formats of one number compare equal. */
export function samePhoneNumber(a: string, b: string): boolean {
  const left = normalizeKenyanPhone(a);
  const right = normalizeKenyanPhone(b);
  return Boolean(left) && left === right;
}
