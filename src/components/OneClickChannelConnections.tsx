import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Facebook,
  Instagram,
  MessageCircle,
  Loader2,
  AlertTriangle,
  RefreshCw,
  LogOut,
  ShieldCheck,
  Sparkles,
  ExternalLink,
  KeyRound,
  Lock,
  Copy,
  Check,
  Globe,
} from 'lucide-react';
import {
  META_APP_ID,
  META_CONFIG_ID,
  WHATSAPP_META_APP_ID,
  WHATSAPP_WABA_ID,
  WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_DISPLAY_PHONE_NUMBER,
  WHATSAPP_GRAPH_API_VERSION,
  APP_ORIGIN,
  WHATSAPP_DEV_CONSOLE_URL,
  GrowthSuiteCredentials,
  FacebookManagedPageOption,
  loadGrowthSuiteCredentials,
  saveGrowthSuiteCredentials,
  loginWithFacebookSdk,
  fetchFacebookManagedPages,
  bindFacebookPageToCredentials,
  disconnectMetaFromCredentials,
  verifyAndResolveWhatsAppPrimaryId,
  bindWhatsAppToCredentials,
  disconnectWhatsAppFromCredentials,
} from '../lib/growthSuiteClient';

interface OneClickChannelConnectionsProps {
  restaurantId?: string | number;
  credentials?: GrowthSuiteCredentials;
  onCredentialsChange?: (next: GrowthSuiteCredentials) => void;
  onMetaSynced?: () => void;
  onWhatsAppSynced?: () => void;
  onWorkspaceSync?: () => void;
  compact?: boolean;
}

export const OneClickChannelConnections: React.FC<OneClickChannelConnectionsProps> = ({
  credentials: externalCreds,
  onCredentialsChange,
  onMetaSynced,
  onWhatsAppSynced,
  onWorkspaceSync,
  compact = false,
}) => {
  const [internalCreds, setInternalCreds] = useState<GrowthSuiteCredentials>(() =>
    loadGrowthSuiteCredentials()
  );

  const creds = externalCreds || internalCreds;

  useEffect(() => {
    if (!externalCreds) {
      setInternalCreds(loadGrowthSuiteCredentials());
    }
  }, [externalCreds]);

  const updateCreds = (next: GrowthSuiteCredentials) => {
    saveGrowthSuiteCredentials(next);
    setInternalCreds(next);
    if (onCredentialsChange) {
      onCredentialsChange(next);
    }
  };

  // Meta OAuth State (Client-Side JS SDK ONLY)
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaMessage, setMetaMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [metaPages, setMetaPages] = useState<FacebookManagedPageOption[]>([]);
  const [currentOrigin, setCurrentOrigin] = useState<string>(() =>
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : APP_ORIGIN
  );
  const [originCopied, setOriginCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setCurrentOrigin(window.location.origin);
    }
  }, []);

  const handleCopyOrigin = async () => {
    const valueToCopy =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : currentOrigin;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(valueToCopy);
      } else {
        const ta = document.createElement('textarea');
        ta.value = valueToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setOriginCopied(true);
      window.setTimeout(() => setOriginCopied(false), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = valueToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setOriginCopied(true);
        window.setTimeout(() => setOriginCopied(false), 2000);
      } catch {
        setMetaMessage({
          type: 'info',
          text: `Copy this exact origin manually: ${valueToCopy}`,
        });
      }
    }
  };

  // WhatsApp Token State (Paanagam Messaging App 2778182889262054, WABA 1153607770460877 & Phone ID 1538899789298059)
  const [waTokenInput, setWaTokenInput] = useState<string>(() => creds.whatsappAccessToken || '');
  const [showWaTokenEditor, setShowWaTokenEditor] = useState<boolean>(
    () => !creds.whatsappConnected
  );
  const [waLoading, setWaLoading] = useState(false);
  const [waMessage, setWaMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (creds.whatsappAccessToken && !waTokenInput) {
      setWaTokenInput(creds.whatsappAccessToken);
    }
    if (!creds.whatsappConnected) {
      setShowWaTokenEditor(true);
    }
  }, [creds.whatsappAccessToken, creds.whatsappConnected]);

  // 1-Click Facebook & Instagram Login (Meta App 29188659877407279 — Client-Side JS SDK Only)
  const handleContinueWithFacebook = async () => {
    setMetaLoading(true);
    setMetaMessage(null);

    try {
      const loginRes = await loginWithFacebookSdk(META_APP_ID);
      if (!loginRes.ok || !loginRes.userAccessToken) {
        setMetaMessage({
          type: 'error',
          text: loginRes.errorAlert || 'Facebook login could not be completed.',
        });
        return;
      }

      const pagesRes = await fetchFacebookManagedPages(loginRes.userAccessToken);
      if (!pagesRes.ok || pagesRes.pages.length === 0) {
        setMetaMessage({
          type: 'error',
          text:
            pagesRes.errorAlert ||
            'No Facebook Pages were returned. Please select at least one Page during Facebook Login.',
        });
        return;
      }

      setMetaPages(pagesRes.pages);

      // Auto-select first page with IG business account, or the first page
      const bestPage =
        pagesRes.pages.find((p) => p.instagramBusinessAccount?.id) || pagesRes.pages[0];
      const next = bindFacebookPageToCredentials(creds, bestPage);
      updateCreds(next);
      if (onMetaSynced) onMetaSynced();
      if (onWorkspaceSync) onWorkspaceSync();

      setMetaMessage({
        type: 'success',
        text: bestPage.instagramBusinessAccount?.id
          ? `Connected Facebook Page "${bestPage.name}" & Instagram ${bestPage.instagramBusinessAccount.username}!`
          : `Connected Facebook Page "${bestPage.name}". (No linked Instagram Business account detected on this Page).`,
      });
    } catch (err: any) {
      setMetaMessage({
        type: 'error',
        text: err?.message || 'Facebook login could not be completed.',
      });
    } finally {
      setMetaLoading(false);
    }
  };

  const handleSelectMetaPage = (pageId: string) => {
    const selected = metaPages.find((p) => p.id === pageId);
    if (!selected) return;
    const next = bindFacebookPageToCredentials(creds, selected);
    updateCreds(next);
    if (onMetaSynced) onMetaSynced();
    if (onWorkspaceSync) onWorkspaceSync();
    setMetaMessage({
      type: 'success',
      text: selected.instagramBusinessAccount?.id
        ? `Switched to "${selected.name}" + Instagram ${selected.instagramBusinessAccount.username}.`
        : `Switched to Facebook Page "${selected.name}".`,
    });
  };

  const handleDisconnectMeta = () => {
    const next = disconnectMetaFromCredentials(creds);
    updateCreds(next);
    setMetaPages([]);
    setMetaMessage({
      type: 'info',
      text: 'Disconnected Facebook & Instagram.',
    });
  };

  // Pre-Configured WhatsApp Token Setup (Paanagam Messaging App 2778182889262054, WABA 1153607770460877 & Phone ID 1538899789298059)
  const handleSaveAndVerifyWhatsAppToken = async () => {
    const cleanToken = waTokenInput.trim();
    if (!cleanToken) {
      setWaMessage({
        type: 'error',
        text: 'Please paste your WhatsApp Access Token from the Meta WhatsApp Dev Console.',
      });
      return;
    }

    setWaLoading(true);
    setWaMessage(null);

    try {
      const resolved = await verifyAndResolveWhatsAppPrimaryId(cleanToken);
      const next = bindWhatsAppToCredentials(creds, {
        accessToken: cleanToken,
        phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
        displayPhoneNumber: resolved.displayPhoneNumber || WHATSAPP_DISPLAY_PHONE_NUMBER,
        verifiedName: resolved.verifiedName || 'Paanagam Messaging',
      });
      updateCreds(next);
      setShowWaTokenEditor(false);
      if (onWhatsAppSynced) onWhatsAppSynced();
      if (onWorkspaceSync) onWorkspaceSync();

      if (resolved.ok) {
        setWaMessage({
          type: 'success',
          text: `Verified WhatsApp WABA ${WHATSAPP_WABA_ID} & Phone ID ${WHATSAPP_PHONE_NUMBER_ID} (${resolved.displayPhoneNumber}) [${resolved.verifiedName}]!`,
        });
      } else {
        setWaMessage({
          type: 'info',
          text: `Saved WhatsApp Access Token for WABA ${WHATSAPP_WABA_ID} & Phone ID ${WHATSAPP_PHONE_NUMBER_ID}. Ready to send via POST /${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages.`,
        });
      }
    } catch {
      const next = bindWhatsAppToCredentials(creds, {
        accessToken: cleanToken,
        phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
      });
      updateCreds(next);
      setShowWaTokenEditor(false);
      setWaMessage({
        type: 'info',
        text: `Saved WhatsApp Access Token for WABA ${WHATSAPP_WABA_ID} & Phone ID ${WHATSAPP_PHONE_NUMBER_ID}.`,
      });
    } finally {
      setWaLoading(false);
    }
  };

  const handleDisconnectWhatsApp = () => {
    const next = disconnectWhatsAppFromCredentials(creds);
    updateCreds(next);
    setWaTokenInput('');
    setShowWaTokenEditor(true);
    setWaMessage({
      type: 'info',
      text: 'Cleared stored WhatsApp Access Token.',
    });
  };

  const fbConnected = Boolean(creds.metaConnected && creds.facebookPageId);
  const igConnected = Boolean(creds.metaConnected && creds.instagramBusinessId);

  return (
    <div className="space-y-6">
      <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-2' : 'xl:grid-cols-2'} gap-6`}>
        {/* CARD 1: 1-CLICK FACEBOOK & INSTAGRAM LOGIN (META APP 29188659877407279) */}
        <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                  <Facebook className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-bold text-stone-900">
                      Namakkal Market — Meta (FB &amp; IG)
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[10px] font-mono font-bold">
                      <Lock className="w-2.5 h-2.5" /> App: {META_APP_ID} · Config: {META_CONFIG_ID}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500">
                    1-click client-side Facebook JS SDK login • Origin:{' '}
                    <span className="font-mono text-[11px]">{APP_ORIGIN}</span>
                  </p>
                </div>
              </div>

              {/* Connection Status Badges */}
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    fbConnected
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-stone-100 text-stone-500 border-stone-200'
                  }`}
                >
                  <Facebook className="w-3 h-3 text-blue-600" />
                  {fbConnected ? 'Connected' : 'Not Connected'}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    igConnected
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-stone-100 text-stone-500 border-stone-200'
                  }`}
                >
                  <Instagram className="w-3 h-3 text-pink-600" />
                  {igConnected ? 'Connected' : 'Not Linked'}
                </span>
              </div>
            </div>

            {/* Connected Account Summary */}
            {fbConnected ? (
              <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 mb-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Active Facebook Page
                    </div>
                    <div className="text-sm font-bold text-stone-900 flex items-center gap-1.5 mt-0.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{creds.facebookPageName || 'Connected Facebook Page'}</span>
                    </div>
                  </div>

                  {igConnected ? (
                    <div className="text-right">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-pink-700">
                        Instagram Business
                      </div>
                      <div className="text-sm font-bold text-stone-900 flex items-center justify-end gap-1.5 mt-0.5">
                        {creds.instagramProfilePictureUrl && (
                          <img
                            src={creds.instagramProfilePictureUrl}
                            alt=""
                            className="w-4 h-4 rounded-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{creds.instagramUsername || 'Connected'}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-right">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                        Instagram Business
                      </div>
                      <div className="text-xs font-medium text-amber-800 mt-0.5">
                        Not linked to this Page
                      </div>
                    </div>
                  )}
                </div>

                {/* Page Selector Dropdown (shown only when multiple pages exist) */}
                {metaPages.length > 1 && (
                  <div className="pt-2 border-t border-emerald-200/70">
                    <label className="block text-[11px] font-bold text-emerald-900 uppercase tracking-wider mb-1.5">
                      Select Managed Facebook Page ({metaPages.length} available)
                    </label>
                    <select
                      value={creds.facebookPageId}
                      onChange={(e) => handleSelectMetaPage(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white text-xs font-bold text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      {metaPages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}{' '}
                          {p.instagramBusinessAccount?.username
                            ? `(+ IG ${p.instagramBusinessAccount.username})`
                            : p.instagramBusinessAccount?.id
                            ? '(+ IG Bound)'
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 mb-5 text-xs text-stone-600 leading-relaxed">
                Click <strong>Continue with Facebook</strong> below to initialize{' '}
                <code className="font-mono text-[11px] text-stone-800">
                  FB.init(&#123; appId: "{META_APP_ID}", version: "v21.0" &#125;)
                </code>{' '}
                and fetch{' '}
                <code className="font-mono text-[11px] text-stone-800">
                  /me/accounts?fields=id,name,access_token,instagram_business_account&#123;id,username&#125;
                </code>{' '}
                directly in the browser.
              </div>
            )}

            {metaMessage && (
              <div
                className={`mb-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  metaMessage.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : metaMessage.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                {metaMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="leading-relaxed font-medium">{metaMessage.text}</div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-stone-100 space-y-3">
            {/* Exact live browser window.location.origin copyable badge for Meta Developer Settings */}
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-900">
                  <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Current Browser Origin (Whitelist in Meta Developer Settings)</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopyOrigin}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    originCopied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white border border-blue-200 text-blue-800 hover:bg-blue-100'
                  }`}
                  title="Copy exact window.location.origin"
                >
                  {originCopied ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Origin</span>
                    </>
                  )}
                </button>
              </div>
              <div
                onClick={handleCopyOrigin}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleCopyOrigin();
                  }
                }}
                title="Click to copy exact window.location.origin"
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-blue-200 font-mono text-[11px] text-slate-900 select-all break-all cursor-pointer hover:border-blue-400 transition-colors"
              >
                {currentOrigin}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleContinueWithFacebook}
                disabled={metaLoading}
                className="flex-1 inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold transition-all shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {metaLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Facebook className="w-4 h-4" />
                )}
                {fbConnected ? 'Reconnect / Switch Facebook Page' : 'Continue with Facebook'}
              </button>

              {fbConnected && (
                <button
                  type="button"
                  onClick={handleDisconnectMeta}
                  className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl border border-stone-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-stone-600 text-xs font-bold transition-colors cursor-pointer"
                  title="Disconnect Facebook & Instagram"
                >
                  <LogOut className="w-4 h-4" />
                  Disconnect
                </button>
              )}
            </div>
          </div>
        </div>

        {/* CARD 2: PAANAGAM MESSAGING WHATSAPP (APP 2778182889262054, WABA 1153607770460877 & PHONE ID 1538899789298059) */}
        <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-bold text-stone-900">
                      Paanagam Messaging — WhatsApp
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-mono font-bold">
                      <Lock className="w-2.5 h-2.5" /> App: {WHATSAPP_META_APP_ID}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-stone-700 text-[10px] font-mono font-bold">
                      <Lock className="w-2.5 h-2.5" /> WABA: {WHATSAPP_WABA_ID}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500">
                    Phone ID {WHATSAPP_PHONE_NUMBER_ID} · {WHATSAPP_DISPLAY_PHONE_NUMBER} · Graph {WHATSAPP_GRAPH_API_VERSION}
                  </p>
                </div>
              </div>

              {/* Connection Status Badge */}
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    creds.whatsappConnected
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <MessageCircle className="w-3 h-3 text-emerald-600" />
                  {creds.whatsappConnected ? 'Connected' : 'Token Needed'}
                </span>
              </div>
            </div>

            {/* Locked WABA & Phone Number ID + 1-Click Helper Link Banner */}
            <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/90 mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="text-xs text-stone-700">
                  <span className="font-semibold">Locked WABA:</span>{' '}
                  <span className="font-mono font-bold text-stone-900">{WHATSAPP_WABA_ID}</span> •{' '}
                  <span className="font-semibold">Phone ID:</span>{' '}
                  <span className="font-mono font-bold text-stone-900">
                    {WHATSAPP_PHONE_NUMBER_ID}
                  </span>
                </div>
              </div>
              <a
                href={WHATSAPP_DEV_CONSOLE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold transition-colors shadow-xs"
              >
                <span>Open Meta WhatsApp Dev Console</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Connected Summary */}
            {creds.whatsappConnected && (
              <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 mb-4 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Verified Business Sender
                    </div>
                    <div className="text-sm font-bold text-stone-900 flex items-center gap-1.5 mt-0.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{creds.whatsappVerifiedName || 'Paanagam Messaging'}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Graph API Endpoint
                    </div>
                    <div className="text-xs font-mono font-bold text-stone-900 mt-0.5">
                      POST /{WHATSAPP_GRAPH_API_VERSION}/{WHATSAPP_PHONE_NUMBER_ID}/messages
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* One-Time WhatsApp Access Token Input */}
            {(showWaTokenEditor || !creds.whatsappConnected) && (
              <div className="mb-4">
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  WhatsApp System User Token (Paanagam Messaging App {WHATSAPP_META_APP_ID})
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={waTokenInput}
                    onChange={(e) => setWaTokenInput(e.target.value)}
                    placeholder="Paste WhatsApp Access Token from Meta Dev Console (EAAG...)"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-mono text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <p className="text-[11px] text-stone-500 mt-1.5">
                  Uses{' '}
                  <code className="px-1 py-0.5 rounded bg-stone-100 text-stone-700 font-mono text-[10px]">
                    POST https://graph.facebook.com/{WHATSAPP_GRAPH_API_VERSION}/{WHATSAPP_PHONE_NUMBER_ID}/messages
                  </code>
                </p>
              </div>
            )}

            {waMessage && (
              <div
                className={`mb-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  waMessage.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : waMessage.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                {waMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="leading-relaxed font-medium">{waMessage.text}</div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3">
            {showWaTokenEditor || !creds.whatsappConnected ? (
              <button
                type="button"
                onClick={handleSaveAndVerifyWhatsAppToken}
                disabled={waLoading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold transition-all shadow-sm disabled:opacity-50"
              >
                {waLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                Verify &amp; Save WhatsApp Token
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowWaTokenEditor(true)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-bold transition-all shadow-sm"
              >
                <RefreshCw className="w-4 h-4" />
                Update WhatsApp Access Token
              </button>
            )}

            {creds.whatsappConnected && (
              <button
                type="button"
                onClick={handleDisconnectWhatsApp}
                className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl border border-stone-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-stone-600 text-xs font-bold transition-colors"
                title="Disconnect WhatsApp"
              >
                <LogOut className="w-4 h-4" />
                Disconnect
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
export default OneClickChannelConnections;
