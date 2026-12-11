import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  type Integration,
  type WhatsAppDiagnosticsReport,
  type WhatsAppHealthPanelResponse,
} from '../lib/api';

const WHATSAPP_META_APP_ID = '2778182889262054';
const DEFAULT_BUSINESS_PORTFOLIO_ID = '1220162205109484';
const DEFAULT_PHONE_NUMBER_ID = '1538899789298059';
const DEFAULT_WABA_ID = '1153607770460877';
const DEFAULT_DISPLAY_PHONE = '+91 94887 13616';
const DEFAULT_GRAPH_API_VERSION = 'v27.0';
const PRESERVED_WEBSITE_WEBHOOK_URL = 'https://96degree.co.in/api/webhooks/whatsapp';
const OBSOLETE_WHATSAPP_ASSET_IDS = new Set([
  '1353107624562971',
  '779454168588200',
  '659350459843324',
  '1141437475556104',
  '1712639070205380',
  '102421852745880',
  '2120765425218505',
]);
const RUNTIME_WEBHOOK_URL =
  typeof window !== 'undefined' && window.location?.origin
    ? `${window.location.origin}/api/webhooks/whatsapp`
    : '/api/webhooks/whatsapp';

interface WhatsAppStatusCardProps {
  restaurantId?: number;
  integration: Integration | undefined;
  onRunDiagnostics: () => void;
  diagnostics: WhatsAppDiagnosticsReport | null;
  loadingDiagnostics: boolean;
  savedVerifyToken?: string;
  onOpenInbox?: () => void;
  onSendTestMessageClick?: () => void;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return 'None yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'None yet';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WhatsAppStatusCard({
  restaurantId,
  integration,
  onRunDiagnostics,
  diagnostics,
  loadingDiagnostics,
  savedVerifyToken,
  onOpenInbox,
  onSendTestMessageClick,
}: WhatsAppStatusCardProps) {
  const [webhookEnv, setWebhookEnv] = useState<'shared' | 'dev'>('shared');
  const [copiedKey, setCopiedKey] = useState<'callback_url' | 'verify_token' | null>(null);
  const [healthData, setHealthData] = useState<WhatsAppHealthPanelResponse | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState<{
    ok: boolean;
    checkedAt: string;
    getVerification: { passed: boolean; httpStatus: number; detail: string };
    postIngestion: { passed: boolean; httpStatus: number; signatureChecked: boolean; detail: string };
    note: string;
  } | null>(null);

  const loadHealth = useCallback(async () => {
    if (!restaurantId) return;
    try {
      const res = await apiRequest<WhatsAppHealthPanelResponse>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/health`
      );
      setHealthData(res);
    } catch {
      // Non-blocking fallback to integration metadata
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth, diagnostics?.checkedAt]);

  const handleTestWebhook = async () => {
    if (!restaurantId) return;
    setTestingWebhook(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        checkedAt: string;
        getVerification: { passed: boolean; httpStatus: number; detail: string };
        postIngestion: { passed: boolean; httpStatus: number; signatureChecked: boolean; detail: string };
        note: string;
      }>(`/api/v1/restaurants/${restaurantId}/whatsapp/test-webhook`, {
        method: 'POST',
      });
      setWebhookTestResult(res);
      await loadHealth();
    } catch (err: any) {
      setWebhookTestResult({
        ok: false,
        checkedAt: new Date().toISOString(),
        getVerification: { passed: false, httpStatus: 500, detail: err?.message || 'Test failed' },
        postIngestion: { passed: false, httpStatus: 500, signatureChecked: false, detail: 'Not completed' },
        note: 'Webhook self-test encountered an error.',
      });
    } finally {
      setTestingWebhook(false);
    }
  };

  const isConnected = integration?.status === 'connected' || healthData?.connectionStatus === 'connected';
  const meta = (integration?.metadata || {}) as Record<string, any>;
  const rawPhoneNumberId = String(
    healthData?.phoneNumberId || meta.phoneNumberId || diagnostics?.phoneNumberId || DEFAULT_PHONE_NUMBER_ID
  ).trim();
  const phoneNumberId =
    !rawPhoneNumberId || OBSOLETE_WHATSAPP_ASSET_IDS.has(rawPhoneNumberId)
      ? DEFAULT_PHONE_NUMBER_ID
      : rawPhoneNumberId;
  const rawWabaId = String(healthData?.wabaId || meta.wabaId || diagnostics?.wabaId || DEFAULT_WABA_ID).trim();
  const wabaId =
    !rawWabaId || OBSOLETE_WHATSAPP_ASSET_IDS.has(rawWabaId)
      ? DEFAULT_WABA_ID
      : rawWabaId;
  const whatsappAppId = String(
    healthData?.whatsappMetaAppId || diagnostics?.whatsappMetaAppId || WHATSAPP_META_APP_ID
  ).trim();
  const businessPortfolioId = String(
    healthData?.businessPortfolioId || diagnostics?.businessPortfolioId || DEFAULT_BUSINESS_PORTFOLIO_ID
  ).trim();
  const graphApiVersion = String(
    healthData?.graphApiVersion || diagnostics?.graphApiVersion || DEFAULT_GRAPH_API_VERSION
  ).trim();
  const displayPhone = String(
    healthData?.displayPhoneNumber ||
      meta.displayPhoneNumber ||
      integration?.accountIdentity ||
      DEFAULT_DISPLAY_PHONE
  );
  const hasVaultToken = Boolean(
    healthData?.hasAccessTokenVaulted || meta.hasVaultToken || diagnostics?.vault?.present
  );
  const qualityRating = String(
    meta.qualityRating && meta.qualityRating !== 'UNKNOWN'
      ? meta.qualityRating
      : diagnostics?.qualityRating && diagnostics.qualityRating !== 'UNKNOWN'
        ? diagnostics.qualityRating
        : 'UNKNOWN'
  );

  const verifyToken = String(
    savedVerifyToken ||
      healthData?.webhookVerifyToken ||
      meta.webhookVerifyToken ||
      diagnostics?.webhookVerifyToken ||
      'localboost_wa_verify'
  ).trim();

  const sharedUrl =
    healthData?.webhookUrls?.primaryShared ||
    diagnostics?.sharedWebhookUrl ||
    RUNTIME_WEBHOOK_URL;
  const devUrl =
    healthData?.webhookUrls?.primaryDev ||
    diagnostics?.devWebhookUrl ||
    RUNTIME_WEBHOOK_URL;
  const preservedWebsiteWebhookUrl =
    healthData?.webhookUrls?.preservedWebsite ||
    diagnostics?.preservedWebsiteWebhookUrl ||
    PRESERVED_WEBSITE_WEBHOOK_URL;
  const activeCallbackUrl = webhookEnv === 'shared' ? sharedUrl : devUrl;

  const health = healthData?.health || diagnostics?.health;
  const deliveryStats = health?.deliveryStats || {
    received: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    sandboxQueued: 0,
  };
  const apiErrors = health?.apiErrors || [];
  const approvedTemplates = (diagnostics?.templates || []).filter(
    (t) => String(t.status || '').toUpperCase() === 'APPROVED'
  );
  const approvedTemplatesCount =
    healthData?.approvedTemplatesCount ?? approvedTemplates.length;
  const campaignReady =
    healthData?.campaignReady ?? Boolean(diagnostics?.campaignReadiness?.ready);

  const isOperational =
    Boolean(phoneNumberId) && hasVaultToken && (isConnected || Boolean(diagnostics));

  const handleCopy = async (key: 'callback_url' | 'verify_token', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      const el = document.createElement('textarea');
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-950">
                Paanagam Messaging — WhatsApp Cloud API
              </h3>
              <span className="text-xs text-slate-500">
                · App {whatsappAppId} · Graph {graphApiVersion}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Registered number {displayPhone} · WABA {wabaId} · Business Portfolio {businessPortfolioId}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isOperational ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Connected</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded">
              <XCircle className="w-3.5 h-3.5 text-slate-400" />
              <span>Disconnected</span>
            </span>
          )}
          {onOpenInbox && (
            <button
              type="button"
              onClick={onOpenInbox}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open WhatsApp Inbox</span>
              {healthData && healthData.unreadTotal > 0 && (
                <span className="px-1.5 py-0.2 bg-white text-emerald-800 rounded text-[10px]">
                  {healthData.unreadTotal}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Primary Identity & Connection Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
        <div className="p-2.5 bg-slate-50 rounded-md min-w-0">
          <p className="text-[11px] font-medium text-slate-500">WhatsApp App ID &amp; Number</p>
          <p className="font-mono text-[11px] sm:text-xs tabular-nums text-slate-900 mt-0.5 break-all">{displayPhone}</p>
          <p className="font-mono text-[10px] text-slate-500 truncate">App: {whatsappAppId}</p>
        </div>
        <div className="p-2.5 bg-slate-50 rounded-md min-w-0">
          <p className="text-[11px] font-medium text-slate-500">WABA &amp; Phone Number ID</p>
          <p className="font-mono text-[11px] sm:text-xs tabular-nums text-slate-900 mt-0.5 break-all">{phoneNumberId}</p>
          <p className="font-mono text-[10px] text-slate-500 truncate">WABA: {wabaId}</p>
        </div>
        <div className="p-2.5 bg-slate-50 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Token &amp; Isolation</p>
          <p className={`font-semibold mt-0.5 ${hasVaultToken ? 'text-emerald-700' : 'text-amber-700'}`}>
            {hasVaultToken ? 'Token Configured' : 'Token Pending'}
          </p>
          <p className="text-[10px] text-slate-500 truncate">
            App Secret: {healthData?.metaAppSecretConfigured ? 'Isolated & Enforced' : 'Pending Env Secret'}
          </p>
        </div>
        <div className="p-2.5 bg-slate-50 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Webhook Status</p>
          <p className={`font-semibold mt-0.5 ${health?.webhookVerified ? 'text-emerald-700' : 'text-amber-700'}`}>
            {health?.webhookVerified ? 'Verified' : 'Awaiting Forwarding'}
          </p>
          <p className="text-[10px] text-slate-500 truncate" title={preservedWebsiteWebhookUrl}>
            Origin: 96degree.co.in
          </p>
        </div>
      </div>

      {/* Activity Timestamps, Quality Rating, Templates & Campaign Readiness */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-2.5 bg-slate-50 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Quality Rating</p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="font-semibold text-slate-900 text-[11px] truncate">{qualityRating}</span>
          </div>
          <p className="text-[10px] text-slate-500 truncate">Graph {graphApiVersion}</p>
        </div>
        <div className="p-2.5 bg-slate-50 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Approved Templates</p>
          <p className="font-mono text-xs font-semibold text-slate-900 mt-0.5">
            {approvedTemplatesCount} Approved
          </p>
          <p className="text-[10px] text-slate-500 truncate">
            {approvedTemplates.length > 0
              ? approvedTemplates.slice(0, 2).map((t) => t.name).join(', ')
              : 'Run diagnostics to sync'}
          </p>
        </div>
        <div className="p-2.5 bg-slate-50 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Campaign Readiness</p>
          <p className={`font-semibold mt-0.5 ${campaignReady ? 'text-emerald-700' : 'text-amber-700'}`}>
            {campaignReady ? 'Ready to Broadcast' : 'Pending Verification'}
          </p>
          <p className="text-[10px] text-slate-500 truncate">
            Last event: {fmtTime(health?.lastWebhookEventAt)}
          </p>
        </div>
        <div className="p-2.5 bg-slate-50 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Traffic Activity</p>
          <p className="font-mono text-[11px] text-slate-900 mt-0.5">
            In: {fmtTime(health?.lastIncomingMessageAt)}
          </p>
          <p className="text-[10px] text-slate-500 truncate">
            Out: {fmtTime(health?.lastOutgoingMessageAt)}
          </p>
        </div>
      </div>

      {/* Delivery Statistics Strip */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100 text-center text-xs">
        <div className="p-2 rounded bg-slate-50 border border-slate-100">
          <p className="text-[10px] text-slate-500">Received</p>
          <p className="text-sm font-bold font-mono text-slate-900">{deliveryStats.received}</p>
        </div>
        <div className="p-2 rounded bg-slate-50 border border-slate-100">
          <p className="text-[10px] text-slate-500">Sent</p>
          <p className="text-sm font-bold font-mono text-emerald-700">{deliveryStats.sent}</p>
        </div>
        <div className="p-2 rounded bg-slate-50 border border-slate-100">
          <p className="text-[10px] text-slate-500">Delivered</p>
          <p className="text-sm font-bold font-mono text-emerald-800">{deliveryStats.delivered}</p>
        </div>
        <div className="p-2 rounded bg-slate-50 border border-slate-100">
          <p className="text-[10px] text-slate-500">Read</p>
          <p className="text-sm font-bold font-mono text-sky-700">{deliveryStats.read}</p>
        </div>
        <div className="p-2 rounded bg-slate-50 border border-slate-100">
          <p className="text-[10px] text-slate-500">Failed</p>
          <p className="text-sm font-bold font-mono text-red-700">{deliveryStats.failed}</p>
        </div>
        <div className="p-2 rounded bg-slate-50 border border-slate-100">
          <p className="text-[10px] text-slate-500">API Errors</p>
          <p className="text-sm font-bold font-mono text-amber-700">{apiErrors.length}</p>
        </div>
      </div>

      {/* Meta App Dashboard Webhook Callback URL & Verify Token Strip */}
      <div className="pt-3 border-t border-slate-100 space-y-3 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <p className="font-semibold text-slate-900">
              Website Forwarding &amp; Localboost Webhook Endpoint
            </p>
            <p className="text-[11px] text-slate-500">
              Primary Meta callback stays at <code className="font-mono text-slate-700">{preservedWebsiteWebhookUrl}</code>. Forward signed payloads to Localboost (<code className="font-mono text-slate-700">/api/webhooks/whatsapp</code>) below.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => setWebhookEnv('shared')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                webhookEnv === 'shared'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Shared Production URL
            </button>
            <button
              type="button"
              onClick={() => setWebhookEnv('dev')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                webhookEnv === 'dev'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Development URL
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 p-3 bg-slate-50 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-medium text-slate-500">
                Meta Webhook Callback URL ({webhookEnv === 'shared' ? 'Shared / Production' : 'Development'})
              </p>
              <p
                data-testid="whatsapp-webhook-callback-url"
                className="font-mono tabular-nums text-xs text-slate-900 break-all select-all"
              >
                {activeCallbackUrl}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('callback_url', activeCallbackUrl)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              {copiedKey === 'callback_url' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied URL</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy Callback URL</span>
                </>
              )}
            </button>
          </div>

          <div className="lg:col-span-4 p-3 bg-slate-50 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-medium text-slate-500">Verify Token</p>
              <p
                data-testid="whatsapp-webhook-verify-token"
                className="font-mono tabular-nums text-xs text-slate-900 truncate select-all"
              >
                {verifyToken}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('verify_token', verifyToken)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              {copiedKey === 'verify_token' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied Token</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy Verify Token</span>
                </>
              )}
            </button>
            </div>
          </div>

          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            Meta’s validator requires a publicly reachable HTTPS URL (no Google login redirect). AI Studio preview URLs (<code className="font-mono">ais-dev-*</code>) redirect external callers (<code className="font-mono">302</code>) — deploy/publish your app to Cloud Run first, then paste your live Cloud Run URL ending in <code className="font-mono">/api/webhooks/whatsapp</code> or <code className="font-mono">/webhook</code>.
          </p>
        </div>

      {/* Action Buttons Bar: Test Webhook, Send Test Message, Verify Connection, Open WhatsApp Inbox */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-100">
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            Tokens encrypted with AES-256-GCM server-side · Supports{' '}
            <code className="font-mono text-slate-700">/api/webhooks/whatsapp</code>,{' '}
            <code className="font-mono text-slate-700">/webhook</code> &amp;{' '}
            <code className="font-mono text-slate-700">/whatsapp/webhook</code>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {restaurantId && (
            <button
              type="button"
              onClick={() => void handleTestWebhook()}
              disabled={testingWebhook}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Webhook className={`w-3.5 h-3.5 ${testingWebhook ? 'animate-spin' : 'text-emerald-600'}`} />
              <span>{testingWebhook ? 'Testing Webhook...' : 'Test Webhook'}</span>
            </button>
          )}
          {onSendTestMessageClick && (
            <button
              type="button"
              onClick={onSendTestMessageClick}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-emerald-600" />
              <span>Send Test Message</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRunDiagnostics}
            disabled={loadingDiagnostics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingDiagnostics ? 'animate-spin' : ''}`} />
            <span>{loadingDiagnostics ? 'Verifying...' : 'Verify Connection'}</span>
          </button>
        </div>
      </div>

      {/* Webhook Self-Test Report */}
      {webhookTestResult && (
        <div
          className={`p-3 rounded-md border text-xs space-y-1.5 ${
            webhookTestResult.ok
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center justify-between font-semibold">
            <span>Webhook Endpoint Self-Test (/api/webhooks/whatsapp)</span>
            <span className="font-mono text-[11px]">{fmtTime(webhookTestResult.checkedAt)}</span>
          </div>
          <p>
            • GET Challenge: <strong>{webhookTestResult.getVerification.passed ? 'PASS' : 'FAIL'}</strong> —{' '}
            {webhookTestResult.getVerification.detail}
          </p>
          <p>
            • POST Event Ingestion: <strong>{webhookTestResult.postIngestion.passed ? 'PASS' : 'FAIL'}</strong> —{' '}
            {webhookTestResult.postIngestion.detail}
          </p>
          <p className="text-[11px] opacity-85 pt-1">{webhookTestResult.note}</p>
        </div>
      )}

      {/* Recent API Errors */}
      {apiErrors.length > 0 && (
        <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-md space-y-1.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-amber-900">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Recent WhatsApp API &amp; Webhook Errors ({apiErrors.length})</span>
          </div>
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {apiErrors.slice(0, 5).map((e) => (
              <div key={e.id} className="text-[11px] text-amber-900 flex items-start justify-between gap-2">
                <span className="break-words">
                  <strong className="font-mono">[{e.operation}]</strong> {e.message}
                </span>
                <span className="font-mono text-[10px] text-amber-700 shrink-0">{fmtTime(e.at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Graph Diagnostics Output */}
      {diagnostics && (
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs">
          <div className="flex items-center justify-between font-medium text-slate-800 border-b border-slate-200 pb-1.5">
            <span>Graph {graphApiVersion} Live Diagnostic Report</span>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {new Date(diagnostics.checkedAt).toLocaleTimeString()}
            </span>
          </div>
          <div className="divide-y divide-slate-200/70">
            {diagnostics.liveProbes.map((p) => (
              <div key={p.id} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-medium text-slate-800">{p.label}</p>
                  {p.detail && <p className="text-[11px] text-slate-600 break-words">{p.detail}</p>}
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-semibold text-[11px] shrink-0 ${
                    p.status === 'pass'
                      ? 'text-emerald-700'
                      : p.status === 'warning'
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  {p.status === 'pass' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                  {p.status === 'warning' && <Activity className="w-3.5 h-3.5 text-amber-600" />}
                  {p.status.toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
