import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const EXCHANGE_TTL_MS = 3 * 60 * 1000;
const MAX_ENTRIES = 1000;

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface PendingExchangeEntry {
  userId: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __geniusOauthStates?: Map<string, PendingStateEntry>;
  __geniusOauthExchanges?: Map<string, PendingExchangeEntry>;
};

const pendingStates = (globalStore.__geniusOauthStates ??= new Map());
const pendingExchanges = (globalStore.__geniusOauthExchanges ??= new Map());

export const OAUTH_STATE_COOKIE = 'genius_oauth_state_nonce';
export const OAUTH_EXCHANGE_COOKIE = 'genius_oauth_exchange';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getGoogleRedirectUri(): string {
  return `${getAppUrl()}/auth/callback`;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [k, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_ENTRIES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expected = Buffer.from(entry.nonceHash, 'utf8');
  const actual = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function createOneTimeExchange(userId: string): string {
  const now = Date.now();
  for (const [k, entry] of pendingExchanges.entries()) {
    if (entry.expiresAt <= now) pendingExchanges.delete(k);
  }
  while (pendingExchanges.size >= MAX_ENTRIES) {
    const oldest = pendingExchanges.keys().next().value;
    if (!oldest) break;
    pendingExchanges.delete(oldest);
  }
  const token = crypto.randomBytes(32).toString('hex');
  pendingExchanges.set(token, { userId, expiresAt: now + EXCHANGE_TTL_MS });
  return token;
}

export function consumeOneTimeExchange(token: string | undefined): string | null {
  if (!token) return null;
  const entry = pendingExchanges.get(token);
  if (!entry) return null;
  pendingExchanges.delete(token);
  if (entry.expiresAt <= Date.now()) return null;
  return entry.userId;
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Google authentication failed.' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Google Sign-In completed. This window will close automatically.'
    : 'Google Sign-In could not complete. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>GENIUS AI — Google Sign-In</title></head>
  <body style="background:#211B1B;color:#F3E9DC;font-family:sans-serif;padding:24px;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
