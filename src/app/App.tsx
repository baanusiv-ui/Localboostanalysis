import { useState } from 'react';
import { BUSINESS_CONFIG } from '@shared/constants/business.js';
import { useFoundationStatus } from '../hooks/useFoundationStatus';
import type { InterfaceLanguage } from '../i18n/translations';
import { TRANSLATIONS } from '../i18n/translations';
import { FoundationLayout } from '../layouts/FoundationLayout';
import { FRONTEND_MODULE_BOUNDARIES } from '../modules';

export function App() {
  const [language, setLanguage] = useState<InterfaceLanguage>('en');
  const { health, readiness, error, loading } = useFoundationStatus();
  const t = TRANSLATIONS[language];

  return (
    <FoundationLayout language={language} onToggleLanguage={setLanguage}>
      <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        {t.devPreviewNotice}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-paanagam-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-paanagam-900">{t.businessProfile}</h2>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-stone-500">{t.locationLabel}</dt>
              <dd className="font-medium text-stone-900">{BUSINESS_CONFIG.location}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-500">{t.hoursLabel}</dt>
              <dd className="font-medium text-stone-900">{BUSINESS_CONFIG.operatingHours}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-500">{t.openingLabel}</dt>
              <dd className="font-medium text-stone-900">{BUSINESS_CONFIG.openingDate}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-500">{t.accessLabel}</dt>
              <dd className="font-medium text-stone-900">Owner Only</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-paanagam-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-paanagam-900">{t.systemStatus}</h2>
          {loading ? (
            <p className="mt-4 text-sm text-stone-500">Checking backend status...</p>
          ) : error ? (
            <p className="mt-4 text-sm text-red-600">{error}</p>
          ) : (
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-stone-500">{t.apiHealth}</span>
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                  {health?.status ?? 'unknown'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500">{t.apiReadiness}</span>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                  {readiness?.status ?? 'unknown'}
                </span>
              </div>
              {readiness && (
                <ul className="mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-600">
                  <li>Firebase Admin: {readiness.dependencies.firebaseAdmin.status}</li>
                  <li>AIRouter: {readiness.dependencies.aiRouter.status}</li>
                  <li>Make EU2: {readiness.dependencies.makeEu2.status}</li>
                </ul>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="mt-8 rounded-xl border border-paanagam-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-paanagam-900">{t.moduleBoundaries}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FRONTEND_MODULE_BOUNDARIES.map((mod) => (
            <div
              key={mod.id}
              className="flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5"
            >
              <span className="text-sm font-medium text-stone-800">
                {mod.number}. {mod.name}
              </span>
              <span className="rounded bg-stone-200 px-2 py-0.5 text-xs text-stone-700">
                {t.scaffoldedLabel}
              </span>
            </div>
          ))}
        </div>
      </section>
    </FoundationLayout>
  );
}
