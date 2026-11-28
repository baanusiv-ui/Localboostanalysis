import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileJson,
  RefreshCw,
  Settings2,
  ShieldCheck,
  AlertTriangle,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';

interface DiagnosticCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface FirebaseConfigResponse {
  logicalProjectId: string;
  applicationName: string;
  source: 'auto_detected_applet' | 'administrator_configured';
  connected: boolean;
  status: 'connected' | 'degraded' | 'unverified';
  activeBackend: {
    projectId: string;
    apiKeyMasked: string;
    authDomain: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    measurementId: string;
    firestoreDatabaseId: string;
    authorizedBackendEndpoint: string;
  };
  diagnostics: {
    status: 'connected' | 'degraded' | 'unverified';
    checkedAt: string;
    target: { projectId: string; databaseId: string };
    checks: DiagnosticCheck[];
  };
  updatedAt: string;
  securityNote: string;
}

interface MasterFirebaseConfigModuleProps {
  restaurantId: number;
}

export function MasterFirebaseConfigModule({ restaurantId }: MasterFirebaseConfigModuleProps) {
  const [data, setData] = useState<FirebaseConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showAdvancedDetails, setShowAdvancedDetails] = useState(false);
  const [reconfiguring, setReconfiguring] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [form, setForm] = useState({
    projectId: '',
    apiKey: '',
    authDomain: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: '',
    measurementId: '',
    firestoreDatabaseId: '',
    authorizedBackendEndpoint: '',
  });

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await apiRequest<FirebaseConfigResponse>(
        `/api/v1/restaurants/${restaurantId}/ecosystem/firebase-config`
      );
      setData(resp);
      setForm({
        projectId: resp.activeBackend.projectId || '',
        apiKey: '',
        authDomain: resp.activeBackend.authDomain || '',
        storageBucket: resp.activeBackend.storageBucket || '',
        messagingSenderId: resp.activeBackend.messagingSenderId || '',
        appId: resp.activeBackend.appId || '',
        measurementId: resp.activeBackend.measurementId || '',
        firestoreDatabaseId: resp.activeBackend.firestoreDatabaseId || '',
        authorizedBackendEndpoint: resp.activeBackend.authorizedBackendEndpoint || '',
      });
      // Automatically collapse configuration fields whenever connected
      if (resp.connected) {
        setReconfiguring(false);
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Unable to load Firebase configuration.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleTestConnection = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const resp = await apiRequest<{
        ok: boolean;
        diagnostics: FirebaseConfigResponse['diagnostics'];
        candidateValidation?: { valid: boolean; errors?: string[]; warnings?: string[] } | null;
      }>(`/api/v1/restaurants/${restaurantId}/ecosystem/firebase-config/test`, {
        method: 'POST',
        body: JSON.stringify(
          reconfiguring && jsonInput.trim()
            ? { rawJson: jsonInput }
            : reconfiguring && form.apiKey.trim()
              ? { candidateConfig: form }
              : {}
        ),
      });
      if (data) {
        setData({ ...data, diagnostics: resp.diagnostics, connected: resp.diagnostics.status === 'connected', status: resp.diagnostics.status });
      }
      setShowDiagnostics(true);
      if (resp.candidateValidation && !resp.candidateValidation.valid) {
        setNotice({
          type: 'error',
          text: (resp.candidateValidation.errors || ['Configuration validation failed.']).join(' '),
        });
      } else {
        setNotice({
          type: resp.ok ? 'ok' : 'error',
          text: resp.ok
            ? 'Independent Firebase backend connection and Firestore reachability verified.'
            : 'Diagnostics completed with items requiring attention.',
        });
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const handleImportJson = () => {
    setNotice(null);
    try {
      const cleaned = jsonInput
        .trim()
        .replace(/^const\s+\w+\s*=\s*/, '')
        .replace(/;\s*$/, '');
      const parsed = JSON.parse(cleaned);
      if (parsed.private_key || parsed.privateKey || parsed.type === 'service_account') {
        setNotice({
          type: 'error',
          text: 'Service account private keys cannot be entered here. Keep private credentials exclusively in server environment secrets.',
        });
        return;
      }
      setForm((prev) => ({
        projectId: String(parsed.projectId || prev.projectId || ''),
        apiKey: String(parsed.apiKey || prev.apiKey || ''),
        authDomain: String(parsed.authDomain || prev.authDomain || ''),
        storageBucket: String(parsed.storageBucket || prev.storageBucket || ''),
        messagingSenderId: String(parsed.messagingSenderId || prev.messagingSenderId || ''),
        appId: String(parsed.appId || prev.appId || ''),
        measurementId: String(parsed.measurementId || prev.measurementId || ''),
        firestoreDatabaseId: String(parsed.firestoreDatabaseId || prev.firestoreDatabaseId || '(default)'),
        authorizedBackendEndpoint: String(
          parsed.authorizedBackendEndpoint || prev.authorizedBackendEndpoint || ''
        ),
      }));
      setNotice({
        type: 'ok',
        text: 'Firebase web configuration JSON parsed into fields. Run Test Connection or Save Configuration to validate and activate.',
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Could not parse JSON. Paste a valid Firebase web config object (projectId, apiKey, authDomain, appId).',
      });
    }
  };

  const handleSaveConfiguration = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const payload = jsonInput.trim() ? { rawJson: jsonInput } : { config: form };
      await apiRequest(`/api/v1/restaurants/${restaurantId}/ecosystem/firebase-config`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setJsonInput('');
      setReconfiguring(false);
      setNotice({
        type: 'ok',
        text: 'Independent Firebase configuration validated and saved. Active backend status collapsed.',
      });
      await loadConfig();
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Validation failed; existing working configuration was preserved.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-36 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
        <div className="h-44 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7]">
            Independent Firebase Configuration
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
            Paanagam Intelligence retains its own dedicated Firebase project, Authentication, Firestore database, and security rules.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            {testing ? 'Testing...' : 'Test Connection'}
          </button>
          <button
            type="button"
            onClick={() => setShowDiagnostics((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Activity className="w-3.5 h-3.5" />
            Connection Diagnostics
          </button>
          <button
            type="button"
            onClick={() => setReconfiguring((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[#3B261C] dark:bg-[#D6A437] text-[#FFF8E7] dark:text-[#17100C] text-xs font-semibold hover:opacity-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
            {reconfiguring ? 'Close Reconfigure' : 'Reconfigure'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Collapsed Connection Status Card (shown cleanly whenever connected) */}
      {data && (
        <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#EFE6D4] dark:border-[#34231A]">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21]">
                <Database className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                  {data.applicationName} Independent Backend
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5 font-mono tabular-nums">
                  <span>Logical ID: {data.logicalProjectId}</span>
                  <span aria-hidden="true">·</span>
                  <span>Project: {data.activeBackend.projectId}</span>
                  <span aria-hidden="true">·</span>
                  <span>Firestore DB: {data.activeBackend.firestoreDatabaseId}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {data.connected ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-300">Connected</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span className="text-amber-700 dark:text-amber-300 capitalize">{data.status}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#6B5142] dark:text-[#D4C2AD]">
              Source:{' '}
              <strong className="text-[#3B261C] dark:text-[#FFF8E7]">
                {data.source === 'auto_detected_applet'
                  ? 'Active Applet Backend'
                  : 'Administrator Validated Config'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setShowAdvancedDetails((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#C66A32] dark:text-[#D6A437] cursor-pointer"
            >
              <span>{showAdvancedDetails ? 'Hide Advanced Details' : 'Advanced Technical Details'}</span>
              {showAdvancedDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {showAdvancedDetails && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs pt-2 border-t border-[#EFE6D4] dark:border-[#34231A]">
              <div>
                <p className="text-[#8B6F5E] dark:text-[#BFA892]">Logical Project ID</p>
                <p className="font-mono text-[#3B261C] dark:text-[#FFF8E7] mt-0.5 truncate">
                  {data.logicalProjectId}
                </p>
              </div>
              <div>
                <p className="text-[#8B6F5E] dark:text-[#BFA892]">Auth Domain</p>
                <p className="font-mono text-[#3B261C] dark:text-[#FFF8E7] mt-0.5 truncate">
                  {data.activeBackend.authDomain || 'Not configured'}
                </p>
              </div>
              <div>
                <p className="text-[#8B6F5E] dark:text-[#BFA892]">Web API Key</p>
                <p className="font-mono text-[#3B261C] dark:text-[#FFF8E7] mt-0.5">
                  {data.activeBackend.apiKeyMasked || 'Masked'}
                </p>
              </div>
              <div>
                <p className="text-[#8B6F5E] dark:text-[#BFA892]">Authorized Backend Endpoint</p>
                <p className="font-mono text-[#3B261C] dark:text-[#FFF8E7] mt-0.5 truncate">
                  {data.activeBackend.authorizedBackendEndpoint || 'Current Host'}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 pt-2 border-t border-[#EFE6D4] dark:border-[#34231A] text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
            <ShieldCheck className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0 mt-0.5" />
            <span>{data.securityNote}</span>
          </div>
        </div>
      )}

      {/* Diagnostics Panel */}
      {showDiagnostics && data?.diagnostics && (
        <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Connection Diagnostics
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-[#6B5142] dark:text-[#D4C2AD]">
              Checked {new Date(data.diagnostics.checkedAt).toLocaleString()}
            </span>
          </div>
          <div className="divide-y divide-[#EFE6D4] dark:divide-[#34231A]">
            {data.diagnostics.checks.map((chk) => (
              <div key={chk.key} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                <div>
                  <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">{chk.label}</p>
                  <p className="text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">{chk.detail}</p>
                </div>
                <span
                  className={`font-semibold whitespace-nowrap shrink-0 ${
                    chk.ok
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {chk.ok ? 'Verified' : 'Attention'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Administrator-Controlled Reconfiguration Form (hidden when connected unless Reconfigure clicked) */}
      {(reconfiguring || !data?.connected) && (
        <div className="rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Administrator Configuration Update
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
              Working Firebase configurations are never overwritten automatically. All changes are validated before saving.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
              Firebase Web Configuration JSON Import
            </label>
            <textarea
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={4}
              placeholder='Paste public Firebase web config JSON: { "projectId": "...", "apiKey": "...", "authDomain": "...", "appId": "...", "firestoreDatabaseId": "..." }'
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
            />
            <button
              type="button"
              onClick={handleImportJson}
              disabled={!jsonInput.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] disabled:opacity-50 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              Parse Web Config JSON
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { key: 'projectId', label: 'Firebase Project ID', placeholder: 'gen-lang-client-...' },
              { key: 'firestoreDatabaseId', label: 'Firestore Database ID', placeholder: 'ai-studio-...' },
              { key: 'apiKey', label: 'Public Web API Key', placeholder: 'AIza... (public browser config only)' },
              { key: 'authDomain', label: 'Auth Domain', placeholder: 'project.firebaseapp.com' },
              { key: 'storageBucket', label: 'Storage Bucket', placeholder: 'project.firebasestorage.app' },
              { key: 'messagingSenderId', label: 'Messaging Sender ID', placeholder: '135557955895' },
              { key: 'appId', label: 'App ID', placeholder: '1:...:web:...' },
              { key: 'measurementId', label: 'Measurement ID (Optional)', placeholder: 'G-...' },
              {
                key: 'authorizedBackendEndpoint',
                label: 'Authorized Backend Endpoint',
                placeholder: 'https://your-paanagam-intelligence-host',
              },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] mb-1">
                  {field.label}
                </label>
                <input
                  type="text"
                  value={(form as any)[field.key]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  placeholder={field.placeholder}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#FFFBF2] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3B261C] dark:text-[#FFF8E7]"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#EFE6D4] dark:border-[#34231A]">
            {data?.connected && (
              <button
                type="button"
                onClick={() => setReconfiguring(false)}
                className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
            >
              Validate Before Activation
            </button>
            <button
              type="button"
              onClick={handleSaveConfiguration}
              disabled={saving}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#C66A32] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Validating & Saving...' : 'Save Configuration'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
