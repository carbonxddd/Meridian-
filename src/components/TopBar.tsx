import React from 'react';
import {
  ArrowLeft,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sun,
} from 'lucide-react';
import type { ActivePage } from '../engine/types';

interface TopBarProps {
  activePage: ActivePage;
  libraryCount: number;
  inTransaction: boolean;
  darkMode: boolean;
  hasCompletedGuide: boolean;
  onNavigate: (page: ActivePage) => void;
  onOpenGuide: () => void;
  onOpenAddLibrary: () => void;
  onToggleTheme: () => void;
}

const PAGE_LABELS: Record<ActivePage, string> = {
  home: 'Home',
  studio: 'Project Map',
  ask: 'Health Report',
  cypher: 'Agent Gate & Lab',
};

const NAV_LINKS: Array<{ id: ActivePage; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'studio', label: 'Map' },
  { id: 'ask', label: 'Report' },
  { id: 'cypher', label: 'Lab' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activePage,
  libraryCount,
  inTransaction,
  darkMode,
  hasCompletedGuide,
  onNavigate,
  onOpenGuide,
  onOpenAddLibrary,
  onToggleTheme,
}) => {
  return (
    <header className="sticky top-0 z-30 border-b border-[#CBBBA8]/90 dark:border-[#3D281D] bg-[#FBF6EE]/95 dark:bg-[#1E130B]/95 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-6">
        {/* Zone 1: Brand mark or clean Back-to-Home breadcrumb */}
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          {activePage === 'home' ? (
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="Meridian Home"
              className="flex items-center gap-2.5 text-left shrink-0 whitespace-nowrap"
            >
              <span
                aria-hidden="true"
                className="w-8 h-8 rounded-lg meridian-gradient-primary text-[#F4E6D2] flex items-center justify-center shadow-sm"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
                  <circle cx="6.5" cy="7" r="2.75" stroke="currentColor" strokeWidth="2" />
                  <circle cx="17.5" cy="7" r="2.75" stroke="currentColor" strokeWidth="2" />
                  <circle cx="12" cy="17.5" r="2.75" fill="currentColor" />
                  <path
                    d="M8.8 8.6L10.8 15M15.2 8.6L13.2 15M9.2 7H14.8"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="font-display text-[17px] font-bold tracking-tight text-[#291C0E] dark:text-[#F4E6D2]">
                Meridian
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                aria-label="Back to Home"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#2F1E14] hover:bg-[#E1D4C2] dark:hover:bg-[#3F291C] border border-[#CBBBA8] dark:border-[#523729] transition-colors shrink-0 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Home
              </button>
              <span aria-hidden="true" className="text-[#A78D78] dark:text-[#6E473B] text-sm">
                /
              </span>
              <span className="font-display text-[15px] font-bold text-[#291C0E] dark:text-[#F4E6D2] truncate whitespace-nowrap">
                {PAGE_LABELS[activePage]}
              </span>
              {libraryCount > 0 && (
                <span className="hidden lg:inline-block text-xs text-[#6E473B] dark:text-[#BEB5A9] tabular-nums whitespace-nowrap">
                  · {libraryCount} {libraryCount === 1 ? 'library' : 'libraries'}
                </span>
              )}
              {inTransaction && (
                <span className="hidden sm:inline-block text-xs font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                  · Safe Test Active
                </span>
              )}
            </div>
          )}
        </div>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_LINKS.map((item) => {
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  isActive
                    ? 'text-[#291C0E] dark:text-[#F4E6D2] border-b-2 border-[#6E473B] dark:border-[#E1D4C2] font-semibold'
                    : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Guide, Add Library (in workspace), Theme Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenGuide}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/55 dark:bg-[#2F1E14] hover:bg-[#E1D4C2] dark:hover:bg-[#3F291C] border border-[#CBBBA8] dark:border-[#523729] transition-colors whitespace-nowrap shrink-0"
          >
            {hasCompletedGuide ? (
              <>
                <RotateCcw className="w-3.5 h-3.5 text-[#6E473B] dark:text-[#E1D4C2]" aria-hidden="true" />
                Play Guide Again
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-[#6E473B] dark:text-[#E1D4C2]" aria-hidden="true" />
                Play Guide
              </>
            )}
          </button>

          {activePage !== 'home' && (
            <button
              type="button"
              onClick={onOpenAddLibrary}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Library
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
            className="p-2 rounded-lg text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/65 dark:hover:bg-[#332116] transition-colors shrink-0"
          >
            {darkMode ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Sleek Mobile Navigation Strip (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden border-t border-[#E1D4C2]/80 dark:border-[#352218] px-3 py-1.5 grid grid-cols-4 gap-1 bg-[#FBF6EE]/95 dark:bg-[#1E130B]/95"
      >
        {NAV_LINKS.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold text-center truncate transition-colors ${
                isActive
                  ? 'bg-[#6E473B] text-[#F4E6D2] dark:bg-[#E1D4C2] dark:text-[#291C0E]'
                  : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:bg-[#E1D4C2]/55 dark:hover:bg-[#2F1E14]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
