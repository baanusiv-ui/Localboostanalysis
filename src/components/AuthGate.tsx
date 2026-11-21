import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleAuthProvider, parseGoogleOAuthError } from '../lib/firebase';
import { ArrowRight, ShieldCheck } from 'lucide-react';

export function AuthGate({ errorMessage }: { errorMessage?: string | null }) {
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setSigningIn(true);
    setLocalError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      const parsed = parseGoogleOAuthError(err);
      setLocalError(parsed.message);
    } finally {
      setSigningIn(false);
    }
  };

  const displayError = localError || errorMessage;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      <div className="flex-1 flex flex-col justify-between p-8 sm:p-12 lg:p-16 max-w-2xl">
        <div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            LocalBoost
          </span>
        </div>

        <div className="my-12 space-y-6">
          <p className="text-xs font-medium tracking-wide text-slate-500">
            Complete Restaurant Visibility, Content Studio, Launch, Goals, Intelligence &amp; POS Platform
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-tight">
            Unified local visibility, bilingual content governance, launch execution, and read-only POS intelligence.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Manage Google Business Profile, Local SEO, Reviews, Content Studio, Campaigns &amp; Approvals, Launch Planner, Growth Goals, Growth Intelligence, Tamil and English Growth Consultant, and Read-Only POS Integrations from your private single-owner workspace (<span className="font-mono text-slate-800">psivakumar1974@gmail.com</span>).
          </p>

          <div className="pt-2 space-y-3">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="inline-flex items-center gap-3 px-6 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{signingIn ? 'Signing in...' : 'Sign in as Owner (Google)'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {displayError && (
              <div className="p-3 border border-red-200 bg-red-50 text-red-800 text-sm rounded-lg">
                {displayError}
              </div>
            )}
          </div>

          <div className="pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
            <div>
              <p className="font-medium text-slate-900">Read-Only POS</p>
              <p className="text-slate-500 text-xs mt-1">
                HTTP GET enforcement &amp; SHA-256 deduplication; zero external POS mutations.
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-900">Tamil &amp; English Advisor</p>
              <p className="text-slate-500 text-xs mt-1">
                Provider-independent restaurant consultant grounded in verified store metrics.
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-900">Owner Approval Gate</p>
              <p className="text-slate-500 text-xs mt-1">
                Every external action requires explicit owner approval and immutable audit logging.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-slate-400" />
          <span>Protected by Firebase Authentication, AES-256-GCM credential vaulting, and audit trails</span>
        </div>
      </div>

      <div className="hidden lg:block lg:w-1/2 relative bg-slate-900 overflow-hidden">
        <img
          src="/src/assets/images/dining_room_interior_1794876832350.jpg"
          alt="South Indian restaurant dining room interior"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent flex flex-col justify-end p-12 text-white">
          <p className="text-xs font-medium text-slate-300">
            Hospitality Growth Operations
          </p>
          <p className="font-display text-2xl font-semibold mt-2 max-w-md leading-snug">
            From pre-launch readiness to peak-hour POS velocity, steer every KPI with verified kitchen telemetry.
          </p>
        </div>
      </div>
    </div>
  );
}
