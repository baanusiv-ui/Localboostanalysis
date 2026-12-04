import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { BUSINESS_CONFIG } from '@shared/constants/business.js';
import { signInOwner } from '../services/firebaseClient';

interface OwnerLoginProps {
  onLoginSuccess: (token: string, email: string) => void;
}

export function OwnerLogin({ onLoginSuccess }: OwnerLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await signInOwner(email, password);
      const token = await user.getIdToken();
      onLoginSuccess(token, user.email ?? email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-paanagam-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-paanagam-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-paanagam-700 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-paanagam-900">{BUSINESS_CONFIG.applicationName}</h1>
            <p className="text-xs text-stone-500">Owner-Only Access • {BUSINESS_CONFIG.tagline}</p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="owner-email" className="block text-xs font-medium text-stone-700">
              Owner Email
            </label>
            <input
              id="owner-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-paanagam-700 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="owner-password" className="block text-xs font-medium text-stone-700">
              Password
            </label>
            <input
              id="owner-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-paanagam-700 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-paanagam-700 px-4 py-2 text-sm font-medium text-white hover:bg-paanagam-800 disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
