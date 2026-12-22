import React, { useState } from 'react';

export interface GoogleOwnerLoginCardProps {
  onVerifyToken: (idToken: string) => Promise<void>;
  dormantMfaEnabled?: boolean;
}

export const GoogleOwnerLoginCard: React.FC<GoogleOwnerLoginCardProps> = ({
  onVerifyToken,
  dormantMfaEnabled = true,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) {
      setError('Google ID token is required.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onVerifyToken(tokenInput.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Google Owner Login" className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-stone-900">Paanagam Owner Sign-In (Google)</h2>
      <p className="mt-1 text-sm text-stone-600">
        {dormantMfaEnabled
          ? 'Verified Google owner login active (optional 2FA dormant; enrolled authenticators retained).'
          : 'Verified Google owner login with 2FA enforcement active.'}
      </p>
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <label className="block text-xs font-medium text-stone-700" htmlFor="pbos-google-id-token">
          Verified Google ID Token
        </label>
        <input
          id="pbos-google-id-token"
          type="password"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="Paste verified Google ID token"
          className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          disabled={loading}
        />
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50"
        >
          {loading ? 'Verifying…' : 'Sign in with Google'}
        </button>
      </form>
    </section>
  );
};
