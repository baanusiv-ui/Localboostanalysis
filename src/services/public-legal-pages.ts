import { CANONICAL_DOMAIN } from './public-landing-service.ts';

export const PRIVACY_POLICY_PATH = '/privacy-policy';
export const DATA_DELETION_PATH = '/data-deletion';

export const LEGAL_ENTITY = {
  appName: 'Paanagam-Intelligence-Hub',
  operatorName: 'Paanagam (பானகம்)',
  location: 'Valayapatty, Namakkal, Tamil Nadu, India',
  fullAddress: '3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India',
  website: CANONICAL_DOMAIN,
  contactEmail: 'psivakumar1974@gmail.com',
  phone: '+91 7871797171',
  effectiveDate: 'November 28, 2026',
  deletionSubject: 'Data Deletion Request — Paanagam Intelligence Hub',
  deletionTurnaround: '7 business days',
} as const;

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSharedLegalStyles(): string {
  return `
    :root {
      --ivory: #FFFBF2;
      --ivory-surface: #FFF8E7;
      --ivory-muted: #F5ECD9;
      --walnut: #3B261C;
      --walnut-deep: #241610;
      --walnut-body: #533B2E;
      --walnut-muted: #765B4B;
      --mustard: #D4A017;
      --mustard-deep: #B5850B;
      --mustard-soft: #FBF1D4;
      --border: #E8DEC8;
    }

    *, *::before, *::after { box-sizing: border-box; }

    html {
      scroll-behavior: smooth;
      -webkit-text-size-adjust: 100%;
    }

    body {
      margin: 0;
      background-color: var(--ivory);
      color: var(--walnut);
      font-family: 'Plus Jakarta Sans', 'Noto Sans Tamil', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 16px;
      line-height: 1.75;
      -webkit-font-smoothing: antialiased;
    }

    a {
      color: var(--walnut);
      text-decoration-color: var(--mustard);
      text-underline-offset: 4px;
      transition: color 160ms ease, text-decoration-color 160ms ease;
    }

    a:hover {
      color: var(--walnut-deep);
      text-decoration-color: var(--walnut);
    }

    a:focus-visible {
      outline: 2px solid var(--mustard-deep);
      outline-offset: 3px;
      border-radius: 4px;
    }

    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: rgba(255, 251, 242, 0.96);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
    }

    .topbar-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 16px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
    }

    .brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 20px;
      font-weight: 700;
      color: var(--walnut-deep);
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
      letter-spacing: -0.01em;
    }

    .topnav {
      display: flex;
      align-items: center;
      gap: 24px;
      overflow-x: auto;
    }

    .topnav a {
      font-size: 14px;
      font-weight: 500;
      color: var(--walnut-body);
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
      padding: 6px 0;
      border-bottom: 2px solid transparent;
    }

    .topnav a:hover {
      color: var(--walnut-deep);
      border-bottom-color: var(--mustard);
    }

    .topnav a[aria-current="page"] {
      color: var(--walnut-deep);
      font-weight: 600;
      border-bottom-color: var(--mustard);
    }

    .cta-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 9px 18px;
      border-radius: 8px;
      background: var(--mustard);
      color: var(--walnut-deep);
      font-size: 13px;
      font-weight: 700;
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
      min-height: 40px;
      transition: background-color 160ms ease, transform 160ms ease;
    }

    .cta-btn:hover {
      background: #C49312;
      color: var(--walnut-deep);
    }

    .document-shell {
      max-width: 820px;
      margin: 0 auto;
      padding: 56px 24px 72px;
    }

    .doc-kicker {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      font-weight: 600;
      color: var(--walnut-muted);
      margin-bottom: 14px;
    }

    .doc-kicker .sep {
      color: var(--mustard-deep);
    }

    h1 {
      font-family: 'Playfair Display', Georgia, serif;
      font-size: clamp(2rem, 4.2vw, 3rem);
      font-weight: 700;
      line-height: 1.18;
      letter-spacing: -0.02em;
      color: var(--walnut-deep);
      margin: 0 0 18px;
      text-wrap: balance;
    }

    .doc-lead {
      font-size: 17px;
      line-height: 1.7;
      color: var(--walnut-body);
      margin: 0 0 28px;
      max-width: 68ch;
    }

    .accent-rule {
      width: 64px;
      height: 3px;
      background: var(--mustard);
      border: 0;
      margin: 0 0 28px;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 16px;
      padding: 20px 24px;
      background: var(--ivory-surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      margin: 0 0 44px;
    }

    .meta-item dt {
      font-size: 12px;
      font-weight: 600;
      color: var(--walnut-muted);
      margin: 0 0 4px;
    }

    .meta-item dd {
      font-size: 14px;
      font-weight: 600;
      color: var(--walnut-deep);
      margin: 0;
      overflow-wrap: anywhere;
    }

    .section-block {
      padding: 32px 0;
      border-top: 1px solid var(--border);
    }

    .section-block h2 {
      font-family: 'Playfair Display', Georgia, serif;
      font-size: clamp(1.35rem, 2.5vw, 1.7rem);
      font-weight: 700;
      line-height: 1.3;
      color: var(--walnut-deep);
      margin: 0 0 14px;
    }

    .section-num {
      color: var(--mustard-deep);
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 14px;
      font-weight: 700;
      margin-right: 8px;
      font-variant-numeric: tabular-nums;
    }

    .section-block p {
      margin: 0 0 14px;
      color: var(--walnut-body);
      max-width: 70ch;
    }

    .section-block p:last-child {
      margin-bottom: 0;
    }

    .detail-list {
      margin: 14px 0 0;
      padding-left: 20px;
      color: var(--walnut-body);
      max-width: 70ch;
    }

    .detail-list li {
      margin-bottom: 10px;
    }

    .detail-list li strong {
      color: var(--walnut-deep);
    }

    .step-list {
      list-style: none;
      margin: 18px 0 0;
      padding: 0;
      display: grid;
      gap: 16px;
    }

    .step-card {
      background: var(--ivory-surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px 24px;
    }

    .step-title {
      font-size: 16px;
      font-weight: 700;
      color: var(--walnut-deep);
      margin: 0 0 8px;
    }

    .step-card p, .step-card ol {
      margin: 0;
      font-size: 15px;
      color: var(--walnut-body);
    }

    .step-card ol {
      padding-left: 20px;
      margin-top: 8px;
    }

    .step-card ol li {
      margin-bottom: 6px;
    }

    .highlight-panel {
      background: var(--mustard-soft);
      border: 1px solid #E5C97B;
      border-radius: 12px;
      padding: 22px 24px;
      margin-top: 18px;
    }

    .highlight-panel p {
      margin: 0 0 12px;
      color: var(--walnut-deep);
      font-size: 15px;
    }

    .highlight-panel p:last-child {
      margin-bottom: 0;
    }

    .subject-code {
      display: inline-block;
      background: var(--ivory);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 4px 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 13.5px;
      color: var(--walnut-deep);
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .action-row {
      margin-top: 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
    }

    .contact-dl {
      display: grid;
      gap: 12px;
      margin: 16px 0 0;
      padding: 22px 24px;
      background: var(--ivory-surface);
      border: 1px solid var(--border);
      border-radius: 12px;
    }

    .contact-row {
      display: grid;
      grid-template-columns: 150px 1fr;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }

    .contact-row:last-child {
      padding-bottom: 0;
      border-bottom: 0;
    }

    .contact-row dt {
      font-size: 13px;
      font-weight: 600;
      color: var(--walnut-muted);
    }

    .contact-row dd {
      margin: 0;
      font-size: 15px;
      font-weight: 500;
      color: var(--walnut-deep);
      overflow-wrap: anywhere;
    }

    .site-footer {
      border-top: 1px solid var(--border);
      background: var(--ivory-muted);
      padding: 28px 24px;
    }

    .footer-inner {
      max-width: 1120px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      font-size: 13px;
      color: var(--walnut-body);
    }

    .footer-links {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 20px;
    }

    .footer-links a {
      font-weight: 500;
      white-space: nowrap;
    }

    @media (max-width: 720px) {
      .topbar-inner {
        padding: 12px 16px;
        gap: 12px;
      }

      .topnav {
        gap: 14px;
      }

      .cta-btn {
        display: none;
      }

      .document-shell {
        padding: 36px 16px 56px;
      }

      .contact-row {
        grid-template-columns: 1fr;
        gap: 4px;
      }
    }
  `;
}

function renderLegalShell(params: {
  title: string;
  description: string;
  canonicalPath: string;
  activeNav: 'privacy' | 'deletion';
  bodyHtml: string;
}): string {
  const canonicalUrl = `${LEGAL_ENTITY.website.replace(/\/+$/, '')}${params.canonicalPath}`;
  const mailtoSupport = `mailto:${LEGAL_ENTITY.contactEmail}?subject=${encodeURIComponent(
    params.activeNav === 'deletion'
      ? LEGAL_ENTITY.deletionSubject
      : 'Privacy Inquiry — Paanagam Intelligence Hub'
  )}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
  <meta name="description" content="${escapeHtml(params.description)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(params.title)}" />
  <meta property="og:description" content="${escapeHtml(params.description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:site_name" content="${escapeHtml(LEGAL_ENTITY.appName)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Tamil:wght@400;600;700&family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>${renderSharedLegalStyles()}</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a href="/" class="brand">Paanagam</a>
      <nav class="topnav" aria-label="Primary navigation">
        <a href="/">Home</a>
        <a href="/valayapatty-cafe">Valayapatty Café</a>
        <a href="${PRIVACY_POLICY_PATH}" ${params.activeNav === 'privacy' ? 'aria-current="page"' : ''}>Privacy Policy</a>
        <a href="${DATA_DELETION_PATH}" ${params.activeNav === 'deletion' ? 'aria-current="page"' : ''}>Data Deletion</a>
      </nav>
      <a href="${escapeHtml(mailtoSupport)}" class="cta-btn">Contact Privacy Team</a>
    </div>
  </header>

  <main class="document-shell">
    ${params.bodyHtml}
  </main>

  <footer class="site-footer">
    <div class="footer-inner">
      <p style="margin: 0;">© 2026 ${escapeHtml(LEGAL_ENTITY.operatorName)} · ${escapeHtml(LEGAL_ENTITY.appName)} · ${escapeHtml(LEGAL_ENTITY.location)}</p>
      <div class="footer-links">
        <a href="/">Home</a>
        <a href="/valayapatty-cafe">Valayapatty Café</a>
        <a href="${PRIVACY_POLICY_PATH}">Privacy Policy</a>
        <a href="${DATA_DELETION_PATH}">Data Deletion</a>
      </div>
    </div>
  </footer>
</body>
</html>`;
}

/**
 * Renders the standalone, crawler-friendly static HTML5 Privacy Policy page (`/privacy-policy`).
 */
export function renderPrivacyPolicyHtml(): string {
  const bodyHtml = `
    <div class="doc-kicker">
      <span>${escapeHtml(LEGAL_ENTITY.appName)}</span>
      <span class="sep" aria-hidden="true">·</span>
      <span>Effective Date: ${escapeHtml(LEGAL_ENTITY.effectiveDate)}</span>
      <span class="sep" aria-hidden="true">·</span>
      <span>${escapeHtml(LEGAL_ENTITY.operatorName)}</span>
    </div>

    <h1>Privacy Policy</h1>
    <p class="doc-lead">
      This Privacy Policy explains how <strong>${escapeHtml(LEGAL_ENTITY.appName)}</strong>, operated by
      <strong>${escapeHtml(LEGAL_ENTITY.operatorName)}</strong> in ${escapeHtml(LEGAL_ENTITY.location)},
      collects, uses, secures, and deletes information connected through Facebook, Instagram, WhatsApp Cloud API,
      and official café channels.
    </p>
    <hr class="accent-rule" />

    <dl class="meta-grid">
      <div class="meta-item">
        <dt>Application Name</dt>
        <dd>${escapeHtml(LEGAL_ENTITY.appName)}</dd>
      </div>
      <div class="meta-item">
        <dt>Operated By</dt>
        <dd>${escapeHtml(LEGAL_ENTITY.operatorName)}</dd>
      </div>
      <div class="meta-item">
        <dt>Effective Date</dt>
        <dd>${escapeHtml(LEGAL_ENTITY.effectiveDate)}</dd>
      </div>
      <div class="meta-item">
        <dt>Official Website</dt>
        <dd><a href="${escapeHtml(LEGAL_ENTITY.website)}">${escapeHtml(LEGAL_ENTITY.website)}</a></dd>
      </div>
    </dl>

    <section class="section-block" id="effective-date">
      <h2><span class="section-num">01.</span>Effective Date</h2>
      <p>
        This Privacy Policy takes effect on <strong>${escapeHtml(LEGAL_ENTITY.effectiveDate)}</strong> and applies to
        all Meta Platform integrations (Facebook Page, Instagram Business, and WhatsApp Cloud API), web analytics,
        and customer feedback workflows managed through ${escapeHtml(LEGAL_ENTITY.appName)}.
      </p>
    </section>

    <section class="section-block" id="overview">
      <h2><span class="section-num">02.</span>Overview</h2>
      <p>
        ${escapeHtml(LEGAL_ENTITY.appName)} is a dedicated business operations, marketing analytics, and customer
        communications platform operated by ${escapeHtml(LEGAL_ENTITY.operatorName)}, located at
        ${escapeHtml(LEGAL_ENTITY.fullAddress)} (Website: <a href="${escapeHtml(LEGAL_ENTITY.website)}">${escapeHtml(LEGAL_ENTITY.website)}</a>).
      </p>
      <p>
        The application helps the café owner and authorized managers monitor social media engagement, respond to
        customer reviews and comments in Tamil and English, and coordinate customer service inquiries sent via
        WhatsApp and our website.
      </p>
    </section>

    <section class="section-block" id="information-we-collect">
      <h2><span class="section-num">03.</span>Information We Collect</h2>
      <p>
        We only collect information that is explicitly authorized by our business administrators through Meta OAuth
        or voluntarily submitted by customers interacting with Paanagam's official channels:
      </p>
      <ul class="detail-list">
        <li>
          <strong>Facebook Page Data:</strong> Authorized Page identifiers, Page insights (reach, impressions,
          engagement metrics), public Page posts, visitor posts, Page recommendations/reviews, and comments posted
          on our official Facebook Page.
        </li>
        <li>
          <strong>Instagram Business Account Data:</strong> Linked Instagram Business account identifiers, media
          performance insights, profile interaction metrics, comments, and public mentions on our official Instagram
          posts and reels.
        </li>
        <li>
          <strong>WhatsApp Cloud API Messages &amp; Receipts:</strong> Customer phone numbers, display names,
          inbound messages, order or catering inquiries, feedback replies, outbound customer-service replies, and
          webhook delivery/read status receipts (such as <em>sent</em>, <em>delivered</em>, and <em>read</em>).
        </li>
        <li>
          <strong>Authorized Staff Access Metadata:</strong> Sign-in email addresses and role identifiers for
          Paanagam's owner and authorized team members accessing the management hub.
        </li>
      </ul>
    </section>

    <section class="section-block" id="how-we-use-information">
      <h2><span class="section-num">04.</span>How We Use Information</h2>
      <p>We use collected information strictly for legitimate café operations and customer service:</p>
      <ul class="detail-list">
        <li>Measuring organic reach, engagement, and campaign performance across Facebook and Instagram.</li>
        <li>Reviewing, classifying, and drafting owner-approved replies to customer reviews, comments, and inquiries in English and Tamil.</li>
        <li>Delivering timely responses and service updates to customers who contact Paanagam via WhatsApp.</li>
        <li>Maintaining audit logs, system reliability, and compliance with Meta Platform Terms.</li>
      </ul>
      <div class="highlight-panel">
        <p>
          <strong>Zero Data Selling or Unauthorized Sharing:</strong> Paanagam (பானகம்) does <strong>not</strong> sell,
          rent, trade, or transfer personal data to data brokers, external advertisers, or unrelated third parties.
          Data is accessed solely by authorized Paanagam personnel and essential cloud infrastructure providers
          operating under strict confidentiality controls.
        </p>
      </div>
    </section>

    <section class="section-block" id="data-storage-security">
      <h2><span class="section-num">05.</span>Data Storage &amp; Security</h2>
      <p>
        All operational records are stored in Google Cloud / Firebase Firestore within isolated tenant collections
        protected by authenticated access controls and role-based permissions.
      </p>
      <ul class="detail-list">
        <li><strong>Encryption in Transit &amp; at Rest:</strong> All API traffic uses HTTPS/TLS encryption, and OAuth tokens are encrypted server-side using AES-256-GCM before storage.</li>
        <li><strong>Crawler &amp; Public Isolation:</strong> Customer records, WhatsApp logs, billing details, and internal recipes are strictly blocked from public access and search crawlers.</li>
        <li><strong>Least-Privilege Access:</strong> Only verified owner and manager accounts can view customer messages or approve outgoing replies.</li>
      </ul>
    </section>

    <section class="section-block" id="data-retention-deletion">
      <h2><span class="section-num">06.</span>Data Retention &amp; Deletion</h2>
      <p>
        We retain Facebook, Instagram, and WhatsApp interaction records only for as long as necessary to provide
        customer support, maintain accurate service history, or satisfy applicable legal obligations.
      </p>
      <p>
        You may revoke ${escapeHtml(LEGAL_ENTITY.appName)}'s Meta permissions at any time from your Facebook or
        Instagram settings, or request complete permanent removal of your records by emailing
        <a href="mailto:${escapeHtml(LEGAL_ENTITY.contactEmail)}?subject=${encodeURIComponent(LEGAL_ENTITY.deletionSubject)}">${escapeHtml(LEGAL_ENTITY.contactEmail)}</a>.
        All verified deletion requests are completed within <strong>${escapeHtml(LEGAL_ENTITY.deletionTurnaround)}</strong>.
        For step-by-step instructions, please visit our <a href="${DATA_DELETION_PATH}">User Data Deletion Instructions</a> page.
      </p>
    </section>

    <section class="section-block" id="contact-information">
      <h2><span class="section-num">07.</span>Contact Information</h2>
      <p>
        If you have questions about this Privacy Policy, your data rights, or our Meta/WhatsApp integrations,
        please contact us directly:
      </p>
      <dl class="contact-dl">
        <div class="contact-row">
          <dt>Operator</dt>
          <dd>${escapeHtml(LEGAL_ENTITY.operatorName)} — ${escapeHtml(LEGAL_ENTITY.appName)}</dd>
        </div>
        <div class="contact-row">
          <dt>Address</dt>
          <dd>${escapeHtml(LEGAL_ENTITY.fullAddress)}</dd>
        </div>
        <div class="contact-row">
          <dt>Website</dt>
          <dd><a href="${escapeHtml(LEGAL_ENTITY.website)}">${escapeHtml(LEGAL_ENTITY.website)}</a></dd>
        </div>
        <div class="contact-row">
          <dt>Privacy Contact</dt>
          <dd><a href="mailto:${escapeHtml(LEGAL_ENTITY.contactEmail)}">${escapeHtml(LEGAL_ENTITY.contactEmail)}</a></dd>
        </div>
        <div class="contact-row">
          <dt>Phone / WhatsApp</dt>
          <dd><a href="tel:+917871797171">${escapeHtml(LEGAL_ENTITY.phone)}</a></dd>
        </div>
      </dl>
    </section>
  `;

  return renderLegalShell({
    title: `Privacy Policy — ${LEGAL_ENTITY.appName} | ${LEGAL_ENTITY.operatorName}`,
    description: `Privacy Policy for ${LEGAL_ENTITY.appName} operated by ${LEGAL_ENTITY.operatorName}, ${LEGAL_ENTITY.location}. Effective ${LEGAL_ENTITY.effectiveDate}.`,
    canonicalPath: PRIVACY_POLICY_PATH,
    activeNav: 'privacy',
    bodyHtml,
  });
}

/**
 * Renders the standalone, crawler-friendly static HTML5 User Data Deletion page (`/data-deletion`).
 */
export function renderDataDeletionHtml(): string {
  const mailtoDeletion = `mailto:${LEGAL_ENTITY.contactEmail}?subject=${encodeURIComponent(
    LEGAL_ENTITY.deletionSubject
  )}&body=${encodeURIComponent(
    'Hello Paanagam Privacy Team,\n\nPlease permanently delete all personal data and connected records associated with my account in Paanagam-Intelligence-Hub.\n\nAccount details for verification (Facebook/Instagram handle, Page ID, WhatsApp phone number, or email):\n\nThank you.'
  )}`;

  const bodyHtml = `
    <div class="doc-kicker">
      <span>${escapeHtml(LEGAL_ENTITY.appName)}</span>
      <span class="sep" aria-hidden="true">·</span>
      <span>Meta Platform Compliance</span>
      <span class="sep" aria-hidden="true">·</span>
      <span>${escapeHtml(LEGAL_ENTITY.operatorName)}</span>
    </div>

    <h1>User Data Deletion Instructions</h1>
    <p class="doc-lead">
      Users and connected page administrators can revoke ${escapeHtml(LEGAL_ENTITY.appName)} permissions at any time
      and request complete permanent removal of all stored Facebook, Instagram, and WhatsApp data.
    </p>
    <hr class="accent-rule" />

    <dl class="meta-grid">
      <div class="meta-item">
        <dt>Application</dt>
        <dd>${escapeHtml(LEGAL_ENTITY.appName)}</dd>
      </div>
      <div class="meta-item">
        <dt>Deletion Contact</dt>
        <dd><a href="mailto:${escapeHtml(LEGAL_ENTITY.contactEmail)}">${escapeHtml(LEGAL_ENTITY.contactEmail)}</a></dd>
      </div>
      <div class="meta-item">
        <dt>Processing Time</dt>
        <dd>Within ${escapeHtml(LEGAL_ENTITY.deletionTurnaround)}</dd>
      </div>
      <div class="meta-item">
        <dt>Operator</dt>
        <dd>${escapeHtml(LEGAL_ENTITY.operatorName)}, Valayapatty</dd>
      </div>
    </dl>

    <section class="section-block" id="revoke-meta-permissions">
      <h2><span class="section-num">01.</span>Revoke App Permissions on Facebook or Instagram</h2>
      <p>
        To immediately stop ${escapeHtml(LEGAL_ENTITY.appName)} from accessing your Facebook Page or Instagram
        Business account, remove the app directly from your Meta account settings:
      </p>
      <ul class="step-list">
        <li class="step-card">
          <p class="step-title">Option A — Remove via Facebook</p>
          <ol>
            <li>Sign in to your Facebook account and open <strong>Settings &amp; Privacy</strong> → <strong>Settings</strong>.</li>
            <li>Select <strong>Apps and Websites</strong> (or <strong>Business Integrations</strong> for business accounts) in the left menu.</li>
            <li>Locate <strong>${escapeHtml(LEGAL_ENTITY.appName)}</strong> in the active apps list.</li>
            <li>Click <strong>Remove</strong> and confirm to revoke all Facebook Page and Instagram API permissions immediately.</li>
          </ol>
        </li>
        <li class="step-card">
          <p class="step-title">Option B — Remove via Instagram</p>
          <ol>
            <li>Open Instagram and go to your profile menu → <strong>Settings and activity</strong>.</li>
            <li>Navigate to <strong>Website permissions</strong> → <strong>Apps and websites</strong>.</li>
            <li>Under <strong>Active</strong>, select <strong>${escapeHtml(LEGAL_ENTITY.appName)}</strong> and tap <strong>Remove</strong>.</li>
          </ol>
        </li>
      </ul>
    </section>

    <section class="section-block" id="email-deletion-request">
      <h2><span class="section-num">02.</span>Request Complete Record Removal by Email</h2>
      <p>
        To permanently delete all records stored by ${escapeHtml(LEGAL_ENTITY.appName)}—including synced Facebook or
        Instagram comments, insights snapshots, OAuth tokens, WhatsApp Cloud API messages/receipts, and customer
        feedback entries—email our privacy contact directly:
      </p>
      <div class="highlight-panel">
        <p><strong>Send Email To:</strong> <a href="mailto:${escapeHtml(LEGAL_ENTITY.contactEmail)}">${escapeHtml(LEGAL_ENTITY.contactEmail)}</a></p>
        <p><strong>Required Subject Line:</strong> <span class="subject-code">${escapeHtml(LEGAL_ENTITY.deletionSubject)}</span></p>
        <p>
          <strong>Include in Your Message:</strong> Your name and the identifier associated with your data
          (Facebook/Instagram username or Page ID, WhatsApp phone number, or email address) so we can locate and
          verify every matching record.
        </p>
        <div class="action-row">
          <a href="${escapeHtml(mailtoDeletion)}" class="cta-btn" style="display:inline-flex;">Send Data Deletion Email</a>
        </div>
      </div>
    </section>

    <section class="section-block" id="timeline-and-scope">
      <h2><span class="section-num">03.</span>What We Delete &amp; Completion Timeline</h2>
      <p>Once we verify your identity and request, we permanently purge:</p>
      <ul class="detail-list">
        <li>All encrypted Meta, Facebook Page, Instagram Business, and WhatsApp access tokens associated with your account.</li>
        <li>All synced Facebook Page comments, recommendations, Instagram comments/mentions, and cached engagement metrics.</li>
        <li>All WhatsApp Cloud API conversation messages, feedback replies, and delivery/read receipts tied to your phone number.</li>
        <li>All unified customer feedback records and reply drafts referencing your profile.</li>
      </ul>
      <p style="margin-top: 14px;">
        <strong>Turnaround Guarantee:</strong> All verified deletion requests are fully completed within
        <strong>${escapeHtml(LEGAL_ENTITY.deletionTurnaround)}</strong>, and we send you a written confirmation email
        from <a href="mailto:${escapeHtml(LEGAL_ENTITY.contactEmail)}">${escapeHtml(LEGAL_ENTITY.contactEmail)}</a> once removal is finished.
      </p>
    </section>

    <section class="section-block" id="contact">
      <h2><span class="section-num">04.</span>Operator &amp; Support Contact</h2>
      <dl class="contact-dl">
        <div class="contact-row">
          <dt>Operator</dt>
          <dd>${escapeHtml(LEGAL_ENTITY.operatorName)} — ${escapeHtml(LEGAL_ENTITY.appName)}</dd>
        </div>
        <div class="contact-row">
          <dt>Location</dt>
          <dd>${escapeHtml(LEGAL_ENTITY.fullAddress)}</dd>
        </div>
        <div class="contact-row">
          <dt>Email</dt>
          <dd><a href="mailto:${escapeHtml(LEGAL_ENTITY.contactEmail)}">${escapeHtml(LEGAL_ENTITY.contactEmail)}</a></dd>
        </div>
        <div class="contact-row">
          <dt>Website</dt>
          <dd><a href="${escapeHtml(LEGAL_ENTITY.website)}">${escapeHtml(LEGAL_ENTITY.website)}</a></dd>
        </div>
        <div class="contact-row">
          <dt>Related Policy</dt>
          <dd><a href="${PRIVACY_POLICY_PATH}">Read our full Privacy Policy</a></dd>
        </div>
      </dl>
    </section>
  `;

  return renderLegalShell({
    title: `User Data Deletion Instructions — ${LEGAL_ENTITY.appName} | ${LEGAL_ENTITY.operatorName}`,
    description: `Step-by-step instructions to revoke Meta permissions and request permanent data deletion from ${LEGAL_ENTITY.appName} within ${LEGAL_ENTITY.deletionTurnaround}.`,
    canonicalPath: DATA_DELETION_PATH,
    activeNav: 'deletion',
    bodyHtml,
  });
}
