import type { ReactNode } from 'react';
import { BUSINESS_CONFIG } from '@shared/constants/business.js';
import type { InterfaceLanguage } from '../i18n/translations';
import { TRANSLATIONS } from '../i18n/translations';

interface FoundationLayoutProps {
  language: InterfaceLanguage;
  onToggleLanguage: (lang: InterfaceLanguage) => void;
  children: ReactNode;
}

export function FoundationLayout({
  language,
  onToggleLanguage,
  children,
}: FoundationLayoutProps) {
  const t = TRANSLATIONS[language];

  return (
    <div className="min-h-screen bg-paanagam-50 text-stone-900">
      <header className="border-b border-paanagam-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-bold text-paanagam-900">{t.appTitle}</h1>
              <span className="rounded-full bg-paanagam-100 px-3 py-0.5 text-xs font-medium text-paanagam-800">
                {t.ownerOnlyBadge}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-stone-600">
              {t.subtitle} • {BUSINESS_CONFIG.tagline}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleLanguage('en')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                language === 'en'
                  ? 'bg-paanagam-700 text-white'
                  : 'bg-paanagam-100 text-paanagam-900 hover:bg-paanagam-200'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onToggleLanguage('ta')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                language === 'ta'
                  ? 'bg-paanagam-700 text-white'
                  : 'bg-paanagam-100 text-paanagam-900 hover:bg-paanagam-200'
              }`}
            >
              தமிழ்
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
