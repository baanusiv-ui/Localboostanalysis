import { Calendar, LogOut, Menu } from 'lucide-react';
import type { DateRangePreset, InterfaceLanguage } from '../i18n/translations';
import { DATE_RANGE_LABELS, TRANSLATIONS } from '../i18n/translations';

interface TopBarProps {
  title: string;
  language: InterfaceLanguage;
  onToggleLanguage: (lang: InterfaceLanguage) => void;
  dateRange: DateRangePreset;
  onChangeDateRange: (range: DateRangePreset) => void;
  onOpenMobileMenu: () => void;
  apiHealthy: boolean | null;
  ownerEmail?: string | null;
  onLogout?: () => void;
}

export function TopBar({
  title,
  language,
  onToggleLanguage,
  dateRange,
  onChangeDateRange,
  onOpenMobileMenu,
  apiHealthy,
  ownerEmail,
  onLogout,
}: TopBarProps) {
  const t = TRANSLATIONS[language];
  const ranges = DATE_RANGE_LABELS[language];

  return (
    <header className="sticky top-0 z-30 border-b border-paanagam-200 bg-white px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="rounded-md p-1.5 text-stone-600 hover:bg-paanagam-100 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-paanagam-900">{title}</h1>
              <span className="rounded-full bg-paanagam-100 px-2.5 py-0.5 text-xs font-medium text-paanagam-800">
                {t.ownerOnlyBadge}
              </span>
            </div>
            <p className="text-xs text-stone-500">{t.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-paanagam-200 bg-paanagam-50 px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5 text-paanagam-700" />
            <select
              aria-label="Date range"
              value={dateRange}
              onChange={(e) => onChangeDateRange(e.target.value as DateRangePreset)}
              className="bg-transparent text-xs font-medium text-stone-800 focus:outline-none"
            >
              {(Object.keys(ranges) as DateRangePreset[]).map((key) => (
                <option key={key} value={key}>
                  {ranges[key]}
                </option>
              ))}
            </select>
          </div>

          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              apiHealthy === true
                ? 'bg-emerald-100 text-emerald-800'
                : apiHealthy === false
                  ? 'bg-red-100 text-red-800'
                  : 'bg-stone-100 text-stone-600'
            }`}
          >
            {apiHealthy === true ? 'API OK' : apiHealthy === false ? 'API Offline' : 'Checking...'}
          </span>

          <div className="flex items-center rounded-md border border-paanagam-200 p-0.5">
            <button
              type="button"
              onClick={() => onToggleLanguage('en')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                language === 'en' ? 'bg-paanagam-700 text-white' : 'text-stone-700 hover:bg-paanagam-100'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onToggleLanguage('ta')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                language === 'ta' ? 'bg-paanagam-700 text-white' : 'text-stone-700 hover:bg-paanagam-100'
              }`}
            >
              தமிழ்
            </button>
          </div>

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title={ownerEmail ?? 'Sign out'}
              className="inline-flex items-center gap-1.5 rounded-md border border-paanagam-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-paanagam-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
