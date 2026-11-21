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
        className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module (overview, studio, intelligence, pos, consultant...)"
            aria-label="Search application modules"
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded">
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
            <div className="py-10 px-4 text-center text-xs text-slate-500">
              No matching module found for &ldquo;{query}&rdquo;.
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
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isHighlighted ? 'text-white' : 'text-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold truncate">{item.label}</span>
                        <span
                          className={`text-[10px] font-mono uppercase px-1.5 py-0.5 border rounded ${
                            isHighlighted
                              ? 'border-slate-600 text-slate-200 bg-slate-800'
                              : 'border-slate-200 text-slate-500 bg-slate-50'
                          }`}
                        >
                          {item.id}
                        </span>
                      </div>
                      <p
                        className={`text-[11px] truncate ${
                          isHighlighted ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {item.section} · {item.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span
                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 border rounded ${
                          isHighlighted
                            ? 'border-slate-600 text-slate-100 bg-slate-800'
                            : 'border-slate-200 text-slate-700 bg-slate-50'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {isCurrent && (
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 border rounded ${
                          isHighlighted
                            ? 'border-emerald-400 text-emerald-200 bg-emerald-950/60'
                            : 'border-emerald-300 text-emerald-800 bg-emerald-50'
                        }`}
                      >
                        CURRENT
                      </span>
                    )}
                    {isHighlighted && (
                      <CornerDownLeft className="w-3.5 h-3.5 text-slate-300" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3 font-mono">
            <span>↑↓ Navigate</span>
            <span>↵ Jump</span>
            <span>ESC Close</span>
          </div>
          <span className="font-mono">{filteredModules.length} module(s)</span>
        </div>
      </div>
    </div>
  );
}
