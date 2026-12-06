import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Check, Search, X, Sparkles } from 'lucide-react';

export interface AppSettingNavItem<K extends string = string> {
  key: K;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ElementType;
  badge?: string;
}

export interface AppSettingNavCategory<K extends string = string> {
  id: string;
  code: string;
  title: string;
  items: AppSettingNavItem<K>[];
}

interface AppSettingNavDropdownProps<K extends string> {
  categories: AppSettingNavCategory<K>[];
  activeKey: K;
  onSelect: (key: K) => void;
  tabNumberMap: Map<K, string>;
  totalModules: number;
}

export function AppSettingNavDropdown<K extends string>({
  categories,
  activeKey,
  onSelect,
  tabNumberMap,
  totalModules
}: AppSettingNavDropdownProps<K>) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const activeContext = useMemo(() => {
    for (const cat of categories) {
      const found = cat.items.find(item => item.key === activeKey);
      if (found) {
        return { category: cat, item: found };
      }
    }
    const firstCat = categories[0];
    return firstCat && firstCat.items[0]
      ? { category: firstCat, item: firstCat.items[0] }
      : null;
  }, [categories, activeKey]);

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return categories;
    return categories
      .map(cat => {
        const catMatch =
          cat.title.toLowerCase().includes(q) || cat.code.toLowerCase().includes(q);
        const items = catMatch
          ? cat.items
          : cat.items.filter(
              item =>
                item.label.toLowerCase().includes(q) ||
                item.shortLabel.toLowerCase().includes(q) ||
                item.description.toLowerCase().includes(q)
            );
        return { ...cat, items };
      })
      .filter(cat => cat.items.length > 0);
  }, [categories, query]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    setIsOpen(prev => {
      const next = !prev;
      if (!next) setQuery('');
      return next;
    });
  };

  const handleChoose = (key: K) => {
    onSelect(key);
    setIsOpen(false);
    setQuery('');
  };

  if (!activeContext) return null;

  const ActiveIcon = activeContext.item.icon;
  const activeNumber = tabNumberMap.get(activeContext.item.key) || '01';
  const paddedTotal = String(totalModules).padStart(2, '0');

  return (
    <div ref={containerRef} className="relative z-40 w-full">
      {/* 3D Light Neon Glassmorphism Trigger */}
      <button
        ref={triggerRef}
        type="button"
        id="mj-appsetting-nav-trigger"
        data-testid="appsetting-nav-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls="mj-appsetting-nav-panel"
        onClick={handleToggle}
        className="mj-neon-nav-trigger w-full rounded-2xl px-3.5 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
      >
        <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
          <div className="mj-neon-nav-icon-badge w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0">
            <ActiveIcon className="w-5 h-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-[#6D28D9] dark:text-[#DAB9FF] truncate">
                {activeContext.category.code}
              </span>
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-purple-100/80 text-[#5B21B6] border border-purple-200/80 dark:bg-[#2E1459] dark:text-[#DAB9FF] dark:border-[#5B35B1] tabular-nums shrink-0">
                {activeNumber}/{paddedTotal}
              </span>
              {activeContext.item.badge && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white/90 text-[#6D28D9] border border-purple-200/90 dark:bg-[#35105E] dark:text-[#EEDBFF] dark:border-[#7135B5]/50 tabular-nums shrink-0">
                  {activeContext.item.badge}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 mt-0.5 min-w-0">
              <span className="font-display text-sm sm:text-base font-extrabold text-[#1F1638] dark:text-white truncate">
                {activeContext.item.label}
              </span>
            </div>

            <p className="text-[11px] text-[#584878] dark:text-[#CABDE8] truncate mt-0.5">
              {activeContext.item.description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-purple-50/90 text-[#5B21B6] border border-purple-200/80 dark:bg-[#2A164F] dark:text-[#DAB9FF] dark:border-[#5B35B1]">
            <Sparkles className="w-3 h-3" />
            <span>Pilih Modul</span>
          </span>
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-white/85 border border-purple-200/80 text-[#5B21B6] dark:bg-[#2A164F] dark:border-[#5B35B1] dark:text-[#DAB9FF] shadow-xs">
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </div>
        </div>
      </button>

      {/* Floating 3D Light Neon Glassmorphism Dropdown Panel */}
      {isOpen && (
        <div
          id="mj-appsetting-nav-panel"
          data-testid="appsetting-nav-panel"
          role="listbox"
          aria-label="Navigasi Modul App Setting"
          className="mj-neon-nav-panel absolute left-0 right-0 top-full mt-2.5 z-50 rounded-2xl overflow-hidden"
        >
          {/* Sticky Quick Filter Header */}
          <div className="p-3 sm:px-4 sm:py-3 border-b border-purple-200/70 dark:border-[#3B1D78] bg-white/75 dark:bg-[#190E31]/90 backdrop-blur-md">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-[#7C3AED] dark:text-[#A78BFA] absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Cari modul, branding, telemetri, atau master data..."
                aria-label="Cari modul App Setting"
                className="mj-neon-nav-search w-full pl-9 pr-9 py-2 rounded-xl text-xs font-medium placeholder:text-[#7C6E9B] dark:placeholder:text-[#9F92BA]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Hapus pencarian modul"
                  className="absolute right-2.5 p-1 rounded-lg text-[#6D28D9] hover:bg-purple-100 dark:text-[#DAB9FF] dark:hover:bg-[#35105E] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Categorized Module List */}
          <div className="p-3 sm:p-4 max-h-[min(48vh,430px)] overflow-y-auto space-y-4">
            {filteredCategories.length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <div className="text-xs font-bold text-[#1F1638] dark:text-white">
                  Modul tidak ditemukan
                </div>
                <p className="text-[11px] text-[#584878] dark:text-[#CABDE8]">
                  Tidak ada modul App Setting yang cocok dengan "{query}".
                </p>
              </div>
            ) : (
              filteredCategories.map(cat => (
                <div key={cat.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[10.5px] font-mono font-extrabold uppercase tracking-wider text-[#6D28D9] dark:text-[#DAB9FF]">
                      {cat.code}
                    </span>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-purple-100/70 text-[#5B21B6] dark:bg-[#2E1459] dark:text-[#DAB9FF] tabular-nums">
                      {cat.items.length} Modul
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {cat.items.map(item => {
                      const Icon = item.icon;
                      const isActive = item.key === activeKey;
                      const num = tabNumberMap.get(item.key) || '01';
                      return (
                        <button
                          key={item.key}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          data-testid={`appsetting-nav-option-${item.key}`}
                          onClick={() => handleChoose(item.key)}
                          className={`w-full min-h-[48px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-2.5 text-left cursor-pointer ${
                            isActive ? 'mj-neon-nav-item-active' : 'mj-neon-nav-item'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                isActive
                                  ? 'bg-white/20 text-white border border-white/30'
                                  : 'bg-purple-50 text-[#6D28D9] border border-purple-200/80 dark:bg-[#2B1A4B] dark:text-[#DAB9FF] dark:border-[#4A258D]'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                                    isActive
                                      ? 'text-white/85'
                                      : 'text-[#7C3AED] dark:text-[#A78BFA]'
                                  }`}
                                >
                                  {num}
                                </span>
                                <span
                                  className={`text-xs font-bold truncate ${
                                    isActive ? 'text-white' : 'text-[#1F1638] dark:text-white'
                                  }`}
                                >
                                  {item.label}
                                </span>
                              </div>
                              <p
                                className={`text-[10.5px] truncate mt-0.5 ${
                                  isActive
                                    ? 'text-white/85'
                                    : 'text-[#584878] dark:text-[#CABDE8]'
                                }`}
                              >
                                {item.description}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {item.badge && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums ${
                                  isActive
                                    ? 'bg-white/20 text-white'
                                    : 'bg-purple-100/85 text-[#5B21B6] border border-purple-200/80 dark:bg-[#2B1A4B] dark:text-[#DAB9FF] dark:border-[#4A258D]'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                            {isActive && (
                              <span className="w-5 h-5 rounded-full bg-white/25 flex items-center justify-center text-white">
                                <Check className="w-3 h-3 stroke-[2.75]" />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
