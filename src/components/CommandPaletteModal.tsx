import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';

export interface CommandPaletteModuleItem {
  id: string;
  label: string;
  subtitle: string;
  section: string;
  keywords?: string[];
  icon: ComponentType<{ className?: string }>;
  badge?: string | null;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  modules: CommandPaletteModuleItem[];
  activeModuleId: string;
  onSelectModule: (moduleId: string) => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  modules,
  activeModuleId,
  onSelectModule,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return modules;
    const terms = q.split(/\s+/).filter(Boolean);
    return modules.filter((m) => {
      const haystack = [
        m.id,
        m.label,
        m.subtitle,
        m.section,
        ...(m.keywords || []),
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });
  }, [modules, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      const activeIdx = modules.findIndex((m) => m.id === activeModuleId);
      setHighlightedIndex(activeIdx >= 0 ? activeIdx : 0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 10);
      return () => window.clearTimeout(timer);
    }
  }, [open, modules, activeModuleId]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLButtonElement>(
      `[data-palette-index="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, open]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'n')) {
      e.preventDefault();
      if (filteredModules.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredModules.length);
      }
      return;
    }

    if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
      e.preventDefault();
      if (filteredModules.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + filteredModules.length) % filteredModules.length
        );
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredModules[highlightedIndex] || filteredModules[0];
      if (target) {
        onSelectModule(target.id);
        onClose();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick module navigation"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E8DEC8] dark:border-[#3E2B21]">
          <Search className="w-4 h-4 text-[#6B5142] dark:text-[#D4C2AD] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to Paanagam Intelligence section (dashboard, analytics, marketing, reviews, backups...)"
            aria-label="Search application modules"
            className="flex-1 text-sm text-[#3B261C] dark:text-[#FFF8E7] placeholder:text-[#8E7463] bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 text-[#6B5142] hover:text-[#3B261C] dark:text-[#D4C2AD] dark:hover:text-[#FFF8E7] rounded cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-[#6B5142] dark:text-[#D4C2AD] bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] rounded">
            ESC
          </kbd>
        </div>

        {/* Matching Modules List */}
        <div
          ref={listRef}
          role="listbox"
          aria-label="Application modules"
          className="max-h-[54vh] overflow-y-auto py-2 px-2 space-y-0.5"
        >
          {filteredModules.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              No matching section found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredModules.map((item, idx) => {
              const Icon = item.icon;
              const isHighlighted = idx === highlightedIndex;
              const isCurrent = item.id === activeModuleId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  data-palette-index={idx}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => {
                    onSelectModule(item.id);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                    isHighlighted
                      ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                      : 'text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isHighlighted
                          ? 'text-[#D6A437] dark:text-[#17100C]'
                          : 'text-[#C66A32] dark:text-[#D6A437]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold truncate">{item.label}</span>
                      </div>
                      <p
                        className={`text-[11px] truncate ${
                          isHighlighted
                            ? 'text-[#FFF8E7]/80 dark:text-[#17100C]/80'
                            : 'text-[#6B5142] dark:text-[#D4C2AD]'
                        }`}
                      >
                        {item.section} · {item.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span className="text-[10px] font-mono font-semibold opacity-80">
                        {item.badge}
                      </span>
                    )}
                    {isCurrent && (
                      <span className="text-[10px] font-mono uppercase opacity-75">
                        Current
                      </span>
                    )}
                    {isHighlighted && <CornerDownLeft className="w-3.5 h-3.5 opacity-80" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 bg-[#FFF8E7] dark:bg-[#1C130E] border-t border-[#E8DEC8] dark:border-[#3E2B21] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
          <div className="flex items-center gap-3 font-mono">
            <span>↑↓ Navigate</span>
            <span>↵ Jump</span>
            <span>ESC Close</span>
          </div>
          <span className="font-mono tabular-nums">{filteredModules.length} destination(s)</span>
        </div>
      </div>
    </div>
  );
}
