import React, { useEffect } from 'react';

export type PublicLegalPageType = 'privacy-policy' | 'data-deletion';

interface PublicLegalPageProps {
  page: PublicLegalPageType;
}

const CONTACT_EMAIL = 'psivakumar1974@gmail.com';
const DELETION_SUBJECT = 'Data Deletion Request — Paanagam Intelligence Hub';
const WEBSITE_URL = 'https://96degree.co.in';

export function PublicLegalPage({ page }: PublicLegalPageProps) {
  const isPrivacy = page === 'privacy-policy';

  useEffect(() => {
    document.title = isPrivacy
      ? 'Privacy Policy — Paanagam-Intelligence-Hub | Paanagam (பானகம்)'
      : 'User Data Deletion Instructions — Paanagam-Intelligence-Hub | Paanagam (பானகம்)';
  }, [isPrivacy]);

  const mailtoDeletion = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
    DELETION_SUBJECT
  )}&body=${encodeURIComponent(
    'Hello Paanagam Privacy Team,\n\nPlease permanently delete all personal data and connected records associated with my account in Paanagam-Intelligence-Hub.\n\nAccount details for verification (Facebook/Instagram handle, Page ID, WhatsApp phone number, or email):\n\nThank you.'
  )}`;

  const mailtoSupport = isPrivacy
    ? `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
        'Privacy Inquiry — Paanagam Intelligence Hub'
      )}`
    : mailtoDeletion;

  return (
    <div className="min-h-screen bg-[#FFFBF2] text-[#3B261C] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FFFBF2]/95 backdrop-blur-sm border-b border-[#E8DEC8]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-6">
          <a
            href="/"
            className="font-display text-xl font-bold tracking-tight text-[#241610] whitespace-nowrap shrink-0"
          >
            Paanagam
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-5 sm:gap-6 text-sm font-medium text-[#533B2E] overflow-x-auto"
          >
            <a
              href="/"
              className="hover:text-[#241610] hover:underline decoration-[#D4A017] underline-offset-4 whitespace-nowrap shrink-0"
            >
              Home
            </a>
            <a
              href="/valayapatty-cafe"
              className="hover:text-[#241610] hover:underline decoration-[#D4A017] underline-offset-4 whitespace-nowrap shrink-0"
            >
              Valayapatty Café
            </a>
            <a
              href="/privacy-policy"
              aria-current={isPrivacy ? 'page' : undefined}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                isPrivacy
                  ? 'text-[#241610] font-semibold border-[#D4A017]'
                  : 'border-transparent hover:text-[#241610] hover:border-[#D4A017]'
              }`}
            >
              Privacy Policy
            </a>
            <a
              href="/data-deletion"
              aria-current={!isPrivacy ? 'page' : undefined}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                !isPrivacy
                  ? 'text-[#241610] font-semibold border-[#D4A017]'
                  : 'border-transparent hover:text-[#241610] hover:border-[#D4A017]'
              }`}
            >
              Data Deletion
            </a>
          </nav>

          <a
            href={mailtoSupport}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 min-h-[40px] rounded-lg bg-[#D4A017] hover:bg-[#C49312] text-[#241610] text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
          >
            Contact Privacy Team
          </a>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {isPrivacy ? (
          <article className="space-y-8">
            <header className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#765B4B]">
                <span>Paanagam-Intelligence-Hub</span>
                <span aria-hidden="true" className="text-[#B5850B]">
                  ·
                </span>
                <span>Effective Date: November 28, 2026</span>
                <span aria-hidden="true" className="text-[#B5850B]">
                  ·
                </span>
                <span>Paanagam (பானகம்)</span>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#241610] text-balance leading-tight">
                Privacy Policy
              </h1>

              <p className="text-base sm:text-lg text-[#533B2E] leading-relaxed max-w-2xl">
                This Privacy Policy explains how <strong className="text-[#241610]">Paanagam-Intelligence-Hub</strong>,
                operated by <strong className="text-[#241610]">Paanagam (பானகம்)</strong> in Valayapatty, Namakkal,
                Tamil Nadu, India, collects, uses, secures, and deletes information connected through Facebook,
                Instagram, WhatsApp Cloud API, and official café channels.
              </p>

              <div className="w-16 h-1 bg-[#D4A017]" />
            </header>

            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-5 rounded-xl bg-[#FFF8E7] border border-[#E8DEC8]">
              <div>
                <dt className="text-xs font-semibold text-[#765B4B]">Application</dt>
                <dd className="text-sm font-semibold text-[#241610] mt-1">Paanagam-Intelligence-Hub</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#765B4B]">Operated By</dt>
                <dd className="text-sm font-semibold text-[#241610] mt-1">Paanagam (பானகம்)</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#765B4B]">Effective Date</dt>
                <dd className="text-sm font-semibold text-[#241610] mt-1">November 28, 2026</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#765B4B]">Website</dt>
                <dd className="text-sm font-semibold text-[#241610] mt-1">
                  <a
                    href={WEBSITE_URL}
                    className="underline decoration-[#D4A017] underline-offset-4 hover:text-[#241610]"
                  >
                    {WEBSITE_URL}
                  </a>
                </dd>
              </div>
            </dl>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">01.</span>
                Effective Date
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                This Privacy Policy is effective as of <strong className="text-[#241610]">November 28, 2026</strong>{' '}
                and governs all Meta Platform integrations (Facebook Page, Instagram Business, and WhatsApp Cloud API),
                analytics, and customer feedback workflows managed through Paanagam-Intelligence-Hub.
              </p>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">02.</span>
                Overview
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                Paanagam-Intelligence-Hub is a business intelligence, analytics, and customer-communications hub
                operated by Paanagam (பானகம்), 3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India
                (Website:{' '}
                <a href={WEBSITE_URL} className="underline decoration-[#D4A017] underline-offset-4">
                  {WEBSITE_URL}
                </a>
                ).
              </p>
              <p className="text-[#533B2E] leading-relaxed">
                It enables authorized Paanagam administrators to review engagement metrics, respond to customer
                feedback in Tamil and English, and coordinate customer inquiries received via WhatsApp and our website.
              </p>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">03.</span>
                Information We Collect
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                We collect only data explicitly authorized by our business administrators via Meta OAuth or submitted
                directly by customers communicating with Paanagam:
              </p>
              <ul className="list-disc pl-5 space-y-2.5 text-[#533B2E] leading-relaxed">
                <li>
                  <strong className="text-[#241610]">Facebook Page:</strong> Page identifiers, Page reach/engagement
                  insights, public Page posts, visitor posts, Page recommendations/reviews, and comments.
                </li>
                <li>
                  <strong className="text-[#241610]">Instagram Business:</strong> Business profile identifiers, media
                  insights, engagement metrics, comments, and public mentions on Paanagam posts and reels.
                </li>
                <li>
                  <strong className="text-[#241610]">WhatsApp Cloud API Messages &amp; Receipts:</strong> Customer
                  phone numbers, display names, inbound messages, inquiries, feedback replies, outbound support
                  messages, and webhook delivery/read receipts (sent, delivered, read).
                </li>
                <li>
                  <strong className="text-[#241610]">Authorized Staff Sign-In Metadata:</strong> Verified email address
                  and role metadata for Paanagam's owner and authorized managers.
                </li>
              </ul>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">04.</span>
                How We Use Information
              </h2>
              <ul className="list-disc pl-5 space-y-2.5 text-[#533B2E] leading-relaxed">
                <li>Analyzing café outreach, engagement, and performance across connected Facebook and Instagram pages.</li>
                <li>Reviewing customer comments, reviews, and inquiries and drafting owner-approved bilingual replies.</li>
                <li>Responding to customer requests and feedback received through WhatsApp Cloud API.</li>
                <li>Maintaining security logs, reliability, and Meta Platform policy compliance.</li>
              </ul>
              <div className="p-5 rounded-xl bg-[#FBF1D4] border border-[#E5C97B] text-sm text-[#241610] leading-relaxed">
                <strong>No Data Selling or Third-Party Sharing:</strong> Paanagam (பானகம்) never sells, rents, trades,
                or shares personal information with third-party advertisers, brokers, or external marketing networks.
              </div>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">05.</span>
                Data Storage &amp; Security
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                Records are stored in Google Cloud / Firebase Firestore within tenant-isolated collections protected by
                role-based access controls, HTTPS/TLS encryption in transit, and server-side AES-256-GCM encryption at
                rest for OAuth tokens. Private operational, billing, and customer records are strictly excluded from
                public routes and crawlers.
              </p>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">06.</span>
                Data Retention &amp; Deletion
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                We retain data only for as long as needed for café operations, customer service, or legal compliance.
                You can revoke Meta permissions at any time via Facebook or Instagram settings and request complete
                permanent deletion within <strong className="text-[#241610]">7 business days</strong>. See our{' '}
                <a href="/data-deletion" className="underline decoration-[#D4A017] underline-offset-4 font-semibold">
                  User Data Deletion Instructions
                </a>{' '}
                for full details.
              </p>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-4">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">07.</span>
                Contact Information
              </h2>
              <dl className="p-5 rounded-xl bg-[#FFF8E7] border border-[#E8DEC8] divide-y divide-[#E8DEC8] text-sm">
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-1">
                  <dt className="font-semibold text-[#765B4B]">Operator</dt>
                  <dd className="text-[#241610] font-medium">Paanagam (பானகம்) — Paanagam-Intelligence-Hub</dd>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-1">
                  <dt className="font-semibold text-[#765B4B]">Address</dt>
                  <dd className="text-[#241610] font-medium">
                    3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020, India
                  </dd>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-1">
                  <dt className="font-semibold text-[#765B4B]">Website</dt>
                  <dd>
                    <a href={WEBSITE_URL} className="underline decoration-[#D4A017] underline-offset-4 font-medium">
                      {WEBSITE_URL}
                    </a>
                  </dd>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-1">
                  <dt className="font-semibold text-[#765B4B]">Email</dt>
                  <dd>
                    <a
                      href={`mailto:${CONTACT_EMAIL}`}
                      className="underline decoration-[#D4A017] underline-offset-4 font-medium"
                    >
                      {CONTACT_EMAIL}
                    </a>
                  </dd>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-1">
                  <dt className="font-semibold text-[#765B4B]">Phone / WhatsApp</dt>
                  <dd className="text-[#241610] font-medium">+91 7871797171</dd>
                </div>
              </dl>
            </section>
          </article>
        ) : (
          <article className="space-y-8">
            <header className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#765B4B]">
                <span>Paanagam-Intelligence-Hub</span>
                <span aria-hidden="true" className="text-[#B5850B]">
                  ·
                </span>
                <span>Meta Platform Compliance</span>
                <span aria-hidden="true" className="text-[#B5850B]">
                  ·
                </span>
                <span>Paanagam (பானகம்)</span>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#241610] text-balance leading-tight">
                User Data Deletion Instructions
              </h1>

              <p className="text-base sm:text-lg text-[#533B2E] leading-relaxed max-w-2xl">
                Users and Page administrators can revoke <strong className="text-[#241610]">Paanagam-Intelligence-Hub</strong>{' '}
                app permissions directly in Facebook or Instagram and request complete removal of all stored records
                within <strong className="text-[#241610]">7 business days</strong>.
              </p>

              <div className="w-16 h-1 bg-[#D4A017]" />
            </header>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-4">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">01.</span>
                Revoke App Permissions via Facebook or Instagram
              </h2>
              <div className="space-y-4">
                <div className="p-5 rounded-xl bg-[#FFF8E7] border border-[#E8DEC8] space-y-2">
                  <h3 className="text-base font-bold text-[#241610]">Option A — Remove via Facebook</h3>
                  <ol className="list-decimal pl-5 space-y-1.5 text-sm sm:text-base text-[#533B2E]">
                    <li>
                      Open Facebook and go to <strong className="text-[#241610]">Settings &amp; Privacy</strong> →{' '}
                      <strong className="text-[#241610]">Settings</strong>.
                    </li>
                    <li>
                      Select <strong className="text-[#241610]">Apps and Websites</strong> (or{' '}
                      <strong className="text-[#241610]">Business Integrations</strong>).
                    </li>
                    <li>
                      Find <strong className="text-[#241610]">Paanagam-Intelligence-Hub</strong> and click{' '}
                      <strong className="text-[#241610]">Remove</strong> to revoke access immediately.
                    </li>
                  </ol>
                </div>

                <div className="p-5 rounded-xl bg-[#FFF8E7] border border-[#E8DEC8] space-y-2">
                  <h3 className="text-base font-bold text-[#241610]">Option B — Remove via Instagram</h3>
                  <ol className="list-decimal pl-5 space-y-1.5 text-sm sm:text-base text-[#533B2E]">
                    <li>
                      Open Instagram and go to <strong className="text-[#241610]">Settings and activity</strong>.
                    </li>
                    <li>
                      Select <strong className="text-[#241610]">Website permissions</strong> →{' '}
                      <strong className="text-[#241610]">Apps and websites</strong>.
                    </li>
                    <li>
                      Locate <strong className="text-[#241610]">Paanagam-Intelligence-Hub</strong> under Active and tap{' '}
                      <strong className="text-[#241610]">Remove</strong>.
                    </li>
                  </ol>
                </div>
              </div>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-4">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">02.</span>
                Request Complete Record Removal by Email
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                To request permanent deletion of all records stored in Paanagam-Intelligence-Hub—including encrypted
                OAuth tokens, synced Facebook/Instagram comments and insights, WhatsApp Cloud API messages/receipts,
                and customer feedback entries—email us directly:
              </p>
              <div className="p-5 rounded-xl bg-[#FBF1D4] border border-[#E5C97B] space-y-3 text-sm sm:text-base text-[#241610]">
                <p>
                  <strong>Email:</strong>{' '}
                  <a href={`mailto:${CONTACT_EMAIL}`} className="underline decoration-[#B5850B] underline-offset-4">
                    {CONTACT_EMAIL}
                  </a>
                </p>
                <p>
                  <strong>Subject Line:</strong>{' '}
                  <code className="px-2 py-0.5 rounded bg-[#FFFBF2] border border-[#E8DEC8] font-mono text-xs sm:text-sm font-semibold">
                    {DELETION_SUBJECT}
                  </code>
                </p>
                <p className="text-[#533B2E] text-sm">
                  Please include your name and the identifier linked to your interaction (Facebook/Instagram handle or
                  Page ID, WhatsApp phone number, or email address) so we can locate and delete every matching record.
                </p>
                <div className="pt-1">
                  <a
                    href={mailtoDeletion}
                    className="inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D4A017] hover:bg-[#C49312] text-[#241610] text-sm font-bold transition-colors"
                  >
                    Send Data Deletion Email
                  </a>
                </div>
              </div>
            </section>

            <section className="pt-7 border-t border-[#E8DEC8] space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#241610]">
                <span className="font-sans text-sm font-bold text-[#B5850B] mr-2 tabular-nums">03.</span>
                Processing Timeline &amp; Confirmation
              </h2>
              <p className="text-[#533B2E] leading-relaxed">
                All verified deletion requests are permanently fulfilled within{' '}
                <strong className="text-[#241610]">7 business days</strong>. Once every associated token, social
                comment, WhatsApp message/receipt, and feedback entry has been purged, we send a written confirmation
                from <strong className="text-[#241610]">{CONTACT_EMAIL}</strong>.
              </p>
              <p className="text-sm text-[#533B2E]">
                For full details on how we handle data, review our{' '}
                <a href="/privacy-policy" className="underline decoration-[#D4A017] underline-offset-4 font-semibold">
                  Privacy Policy
                </a>
                .
              </p>
            </section>
          </article>
        )}
      </main>

      <footer className="border-t border-[#E8DEC8] bg-[#F5ECD9]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#533B2E]">
          <p>
            © 2026 Paanagam (பானகம்) · Paanagam-Intelligence-Hub · Valayapatty, Namakkal, Tamil Nadu, India
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <a href="/" className="hover:text-[#241610] underline decoration-[#D4A017] underline-offset-4">
              Home
            </a>
            <a
              href="/valayapatty-cafe"
              className="hover:text-[#241610] underline decoration-[#D4A017] underline-offset-4"
            >
              Valayapatty Café
            </a>
            <a
              href="/privacy-policy"
              className="hover:text-[#241610] underline decoration-[#D4A017] underline-offset-4"
            >
              Privacy Policy
            </a>
            <a
              href="/data-deletion"
              className="hover:text-[#241610] underline decoration-[#D4A017] underline-offset-4"
            >
              Data Deletion
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
