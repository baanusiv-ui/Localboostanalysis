import { verifyGoogleIdToken } from './google-id-token-verifier.mjs';

const COOKIE_NAME = 'pbos_google_challenge';

export function parseCookieHeader(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function createGoogleOwnerAuthHandlers({
  issueChallenge,
  verifyAndBindOwner,
  expectedAudience,
  isProduction = process.env.NODE_ENV === 'production',
}) {
  return {
    async handleChallenge(req, res) {
      try {
        const result = await issueChallenge({
          appId: 'pbos',
          userAgent: String(req.headers?.['user-agent'] || ''),
        });
        const cookieFlags = [
          `${COOKIE_NAME}=${encodeURIComponent(result.challengeCookie)}`,
          'Path=/',
          'HttpOnly',
          'SameSite=Lax',
          'Max-Age=300',
        ];
        if (isProduction) cookieFlags.push('Secure');
        res.setHeader('Set-Cookie', cookieFlags.join('; '));
        res.status(200).json({
          challengeId: result.challengeId,
          nonceHash: result.nonceHash,
          expiresAt: result.expiresAt,
        });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to issue Google challenge.' });
      }
    },

    async handleVerify(req, res) {
      try {
        const cookies = parseCookieHeader(req.headers?.cookie);
        const challengeCookie = cookies[COOKIE_NAME];
        if (!challengeCookie) {
          res.status(401).json({ error: 'Missing challenge cookie.' });
          return;
        }
        const idToken = req.body?.idToken;
        const claims = await verifyGoogleIdToken({ idToken, expectedAudience });
        const bound = await verifyAndBindOwner({
          challengeCookie,
          claims,
        });
        res.status(200).json({
          authenticated: true,
          ownerUid: bound.ownerUid,
          email: claims.email,
          aal: bound.aal ?? 'aal1',
          dormantMfaMode: Boolean(bound.dormantMfaMode),
        });
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Google verification failed.' });
      }
    },
  };
}
