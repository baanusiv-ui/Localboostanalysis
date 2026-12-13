import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useDialogA11y } from '../../hooks/useDialogA11y';

export interface SubTabNavItem {
  id: string;
  label: string;
  shortLabel?: string;
  description?: string;
}

export interface SubTabNavGroup {
  label: string;
  ids: readonly string[];
}

export interface SubTabNavProps {
  tabs: readonly SubTabNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel: string;
  /** Optional grouping used by the mobile bottom sheet (e.g. Settings). Tabs not listed fall into "More". */
  groups?: readonly SubTabNavGroup[];
}

const SEGMENTED_MAX = 4;
const SEARCH_MIN = 7;

function useRovingKeys(tabs: readonly SubTabNavItem[], onSelect: (id: string) => void) {
  return (event: KeyboardEvent<HTMLElement>, index: number) => {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    onSelect(tabs[next].id);
    const list = event.currentTarget.parentElement;
    (list?.querySelectorAll<HTMLElement>('[role="tab"]')[next])?.focus();
  };
}

/**
 * Sub-tab navigation. Small sets render as an iOS-style segmented control; larger sets render
 * as the desktop underline bar plus a searchable, grouped bottom sheet on phones/tablets.
 * Purely presentational: callers keep ownership of routing, history and RBAC filtering.
 */
export function SubTabNav({ tabs, activeId, onSelect, ariaLabel, groups }: SubTabNavProps) {
  const onKeys = useRovingKeys(tabs, onSelect);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [query, setQuery] = useState('');
  const closeSheet = () => {
    setSheetOpen(false);
    setQuery('');
  };
  const sheetRef = useDialogA11y(sheetOpen, closeSheet);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (t: SubTabNavItem) =>
      !q || `${t.label} ${t.shortLabel ?? ''} ${t.description ?? ''}`.toLowerCase().includes(q);
    if (!groups || groups.length === 0) {
      return [{ label: '', items: tabs.filter(match) }].filter((g) => g.items.length > 0);
    }
    const seen = new Set<string>();
    const result = groups.map((g) => {
      const items = g.ids
        .map((id) => tabs.find((t) => t.id === id))
        .filter((t): t is SubTabNavItem => Boolean(t) && match(t as SubTabNavItem));
      g.ids.forEach((id) => seen.add(id));
      return { label: g.label, items };
    });
    const rest = tabs.filter((t) => !seen.has(t.id) && match(t));
    if (rest.length) result.push({ label: 'More', items: rest });
    return result.filter((g) => g.items.length > 0);
  }, [groups, tabs, query]);

  if (tabs.length <= 1) return null;

  if (tabs.length <= SEGMENTED_MAX) {
    return (
      <div className="px-4 sm:px-6 py-2.5 bg-white dark:bg-[#1E140F] border-b border-[#E8DEC8] dark:border-[#3E2B21]">
        <div
          role="tablist"
          aria-label={ariaLabel}
          data-subtab-nav="segmented"
          className="grid gap-0.5 p-0.5 rounded-xl bg-[#F1E8D4] dark:bg-[#2C1E17] max-w-2xl"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map((tab, index) => {
            const isActive = tab.id === active.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                title={tab.description}
                onClick={() => onSelect(tab.id)}
                onKeyDown={(e) => onKeys(e, index)}
                className={`min-h-[44px] px-2 rounded-[10px] text-[13px] leading-tight break-words text-center cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-white dark:bg-[#4A3328] text-[#3E2723] dark:text-[#FFF8E7] font-semibold shadow-sm'
                    : 'text-[#6B5142] dark:text-[#D4C2AD] font-medium hover:text-[#3E2723] dark:hover:text-[#FFF8E7]'
                }`}
              >
                {tab.shortLabel || tab.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#1E140F] border-b border-[#E8DEC8] dark:border-[#3E2B21] px-4 sm:px-6">
      {/* Phones / tablets: one compact trigger + bottom sheet */}
      <div className="lg:hidden py-2.5">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          data-subtab-nav="sheet-trigger"
          onClick={() => setSheetOpen(true)}
          className="w-full min-h-[44px] flex items-center justify-between gap-3 rounded-xl bg-[#F1E8D4] dark:bg-[#2C1E17] px-3.5 text-left text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] cursor-pointer"
        >
          <span className="min-w-0 break-words">{active.label}</span>
          <span className="flex items-center gap-1.5 shrink-0 text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD]">
            {tabs.length} views <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* Desktop: underline tab bar */}
      <div className="hidden lg:block overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max" role="tablist" aria-label={ariaLabel} data-subtab-nav="underline">
          {tabs.map((tab, index) => {
            const isActive = tab.id === active.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                title={tab.description}
                onClick={() => onSelect(tab.id)}
                onKeyDown={(e) => onKeys(e, index)}
                className={`px-3 py-2.5 min-h-[44px] border-b-2 text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'border-[#3E2723] text-[#3E2723] dark:border-[#D6A437] dark:text-[#FFF8E7] font-semibold'
                    : 'border-transparent text-[#6B5142] dark:text-[#C5AE96] hover:text-[#3E2723] dark:hover:text-[#FFF8E7] font-medium'
                }`}
              >
                {tab.shortLabel || tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {sheetOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/50 cursor-default" onClick={closeSheet} />
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            tabIndex={-1}
            className="relative max-h-[85dvh] flex flex-col rounded-t-2xl bg-[#FFFBF2] dark:bg-[#221712] shadow-2xl outline-none pb-[env(safe-area-inset-bottom)]"
          >
            <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
              <h2 className="text-base font-semibold text-[#3E2723] dark:text-[#FFF8E7]">{ariaLabel}</h2>
              <button
                type="button"
                onClick={closeSheet}
                aria-label="Close"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            {tabs.length >= SEARCH_MIN && (
              <div className="px-4 pb-2">
                <label className="relative block">
                  <span className="sr-only">Search views</span>
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B5142] dark:text-[#D4C2AD]" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search"
                    enterKeyHint="search"
                    className="w-full min-h-[44px] rounded-xl bg-[#F1E8D4] dark:bg-[#2C1E17] pl-9 pr-3 text-base text-[#3E2723] dark:text-[#FFF8E7] placeholder:text-[#6B5142] dark:placeholder:text-[#C5AE96]"
                  />
                </label>
              </div>
            )}
            <div className="overflow-y-auto overscroll-contain px-4 pb-4 space-y-4">
              {grouped.length === 0 && (
                <p className="py-6 text-center text-sm text-[#6B5142] dark:text-[#D4C2AD]">No matching views.</p>
              )}
              {grouped.map((group) => (
                <section key={group.label || 'all'}>
                  {group.label && (
                    <h3 className="px-1 pb-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B5142] dark:text-[#D4C2AD]">
                      {group.label}
                    </h3>
                  )}
                  <ul className="rounded-xl overflow-hidden bg-white dark:bg-[#2C1E17] divide-y divide-[#E8DEC8] dark:divide-[#3E2B21] border border-[#E8DEC8] dark:border-[#3E2B21]">
                    {group.items.map((tab) => {
                      const isActive = tab.id === active.id;
                      return (
                        <li key={tab.id}>
                          <button
                            type="button"
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => {
                              onSelect(tab.id);
                              closeSheet();
                            }}
                            className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-2 text-left cursor-pointer"
                          >
                            <span className="min-w-0">
                              <span className="block text-[15px] break-words text-[#3E2723] dark:text-[#FFF8E7]">{tab.label}</span>
                              {tab.description && (
                                <span className="block text-xs break-words text-[#6B5142] dark:text-[#D4C2AD]">{tab.description}</span>
                              )}
                            </span>
                            {isActive && <Check className="w-4 h-4 shrink-0 text-[#D97706]" aria-hidden="true" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
