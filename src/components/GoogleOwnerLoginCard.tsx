import React, { useEffect, useRef, useState } from 'react';

type GoogleAccountsId = {
  initialize: (cfg: {
    client_id: string;
    nonce?: string;
    callback: (res: { credential?: string }) => void;
  }) => void;
  renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
};

function getGisId(): GoogleAccountsId | undefined {
  return (window as unknown as { google?: { accounts?: { id?: GoogleAccountsId } } }).google?.accounts?.id;
}

export interface GoogleOwnerLoginCardProps {
  clientId?: string;
  challengeEndpoint?: string;
  verifyEndpoint?: string;
  onAuthenticated?: (session: { ownerUid: string; email: string; aal: string; dormantMfaMode: boolean }) => void;
  serverEnforcedAal?: 'aal1' | 'aal2';
}

export const GoogleOwnerLoginCard: React.FC<GoogleOwnerLoginCardProps> = ({
  clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '',
  challengeEndpoint = '/api/v1/pbos/auth/google/challenge',
  verifyEndpoint = '/api/v1/pbos/auth/google/verify',
  onAuthenticated,
  serverEnforcedAal = 'aal2',
}) => {
  const buttonRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gisReady, setGisReady] = useState(false);

  useEffect(() => {
    let active = true;
    const gisId = getGisId();
    if (!clientId || !gisId || !buttonRef.current) {
      return;
    }

    async function initGis() {
      try {
        const res = await fetch(challengeEndpoint, { method: 'POST', credentials: 'include' });
        if (!res.ok) throw new Error('Unable to initialize Google sign-in challenge.');
        const { nonceHash } = (await res.json()) as { nonceHash?: string };
        const currentGis = getGisId();
        if (!active || !buttonRef.current || !currentGis) return;

        currentGis.initialize({
          client_id: clientId,
          nonce: nonceHash,
          callback: async (response: { credential?: string }) => {
            if (!response.credential) {
              setError('Google sign-in did not return a credential.');
              return;
            }
            setLoading(true);
            setError(null);
            try {
              const verifyRes = await fetch(verifyEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ idToken: response.credential }),
              });
              const payload = await verifyRes.json();
              if (!verifyRes.ok) {
                throw new Error(payload?.error || 'Google verification failed.');
              }
              onAuthenticated?.(payload);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Google verification failed.');
            } finally {
              setLoading(false);
            }
          },
        });

        currentGis.renderButton(buttonRef.current, {
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
        });
        setGisReady(true);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Google sign-in unavailable.');
      }
    }

    void initGis();
    return () => {
      active = false;
    };
  }, [clientId, challengeEndpoint, verifyEndpoint, onAuthenticated]);

  return (
    <section aria-label="Google Owner Login" className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-stone-900">Paanagam Owner Sign-In (Google)</h2>
      <p className="mt-1 text-sm text-stone-600">
        Server-enforced MFA policy: <span className="font-medium uppercase">{serverEnforcedAal}</span> (existing enrolled authenticators retained).
      </p>
      <div className="mt-4">
        <div ref={buttonRef} />
        {!gisReady && !error && (
          <p className="text-xs text-stone-500">
            {clientId ? 'Loading Google Identity Services…' : 'Google Client ID not configured.'}
          </p>
        )}
        {loading && <p className="mt-2 text-xs text-amber-700">Verifying Google session…</p>}
        {error && (
          <p role="alert" className="mt-2 text-xs text-red-600">
            {error}
          </p>
        )}
      </div>
    </section>
  );
};
