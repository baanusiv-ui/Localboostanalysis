/**
 * Trusted Google ID token verifier for PBOS owner-only login.
 * Fails closed on missing audience, unverified email, wrong issuer, or expired token.
 */
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export async function verifyGoogleIdToken({
  idToken,
  expectedAudience,
  fetchImpl = globalThis.fetch,
}) {
  if (typeof idToken !== 'string' || idToken.trim().length < 20) {
    throw new Error('Missing or malformed Google ID token.');
  }
  if (typeof expectedAudience !== 'string' || !expectedAudience.trim()) {
    throw new Error('Google OAuth client ID (audience) is not configured.');
  }
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken.trim())}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error('Google ID token verification rejected.');
  }
  const claims = await res.json();
  if (!claims || typeof claims !== 'object') {
    throw new Error('Invalid Google tokeninfo payload.');
  }
  if (!VALID_ISSUERS.has(String(claims.iss || ''))) {
    throw new Error('Untrusted Google token issuer.');
  }
  if (String(claims.aud || '') !== expectedAudience.trim()) {
    throw new Error('Google token audience mismatch.');
  }
  if (claims.email_verified !== true && claims.email_verified !== 'true') {
    throw new Error('Google account email is not verified.');
  }
  const exp = Number(claims.exp);
  if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) {
    throw new Error('Google ID token has expired.');
  }
  if (typeof claims.sub !== 'string' || !claims.sub.trim() || typeof claims.email !== 'string' || !claims.email.trim()) {
    throw new Error('Google ID token missing subject or email.');
  }
  return {
    sub: claims.sub.trim(),
    email: claims.email.trim().toLowerCase(),
    emailVerified: true,
    nonce: typeof claims.nonce === 'string' ? claims.nonce : null,
    exp,
  };
}
