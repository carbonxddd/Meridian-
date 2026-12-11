import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Download,
  Gauge,
  Layers,
  Lock,
  Moon,
  Network,
  Play,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
} from 'lucide-react';
import { SAMPLE_PRESETS, type SamplePresetId } from '../engine/sampleGraphs';

interface StartScreenProps {
  darkMode: boolean;
  onStart: () => void;
  onStartWithGuide: () => void;
  onStartWithPreset: (presetId: SamplePresetId) => void;
  onDownloadTestFile: () => void;
  onToggleTheme: () => void;
}

type HighlightTab = 'security' | 'relate' | 'swaps' | 'mcp';

const HIGHLIGHT_TABS: Array<{
  id: HighlightTab;
  label: string;
  icon: React.FC<{ className?: string }>;
  headline: string;
  points: Array<{ label: string; value: string }>;
}> = [
  {
    id: 'security',
    label: '100% Secure',
    icon: ShieldCheck,
    headline: 'Air-gapped & private — nothing leaves your device.',
    points: [
      { label: 'Data Transfer', value: '0 bytes uploaded' },
      { label: 'Audit Proof', value: 'Offline SHA-256 receipt' },
      { label: 'MCP Privacy', value: '--zero-leak redaction' },
    ],
  },
  {
    id: 'relate',
    label: 'Relate by Neo4j',
    icon: Network,
    headline: 'Native graph engine in browser WASM & local .rl files.',
    points: [
      { label: 'Traversal', value: 'Cypher 25 SHORTEST 1' },
      { label: 'Scale Verified', value: '250K nodes · 500K edges' },
      { label: 'Endurance', value: '10K ops · 0 leaks' },
    ],
  },
  {
    id: 'swaps',
    label: 'Safe Swaps',
    icon: Sparkles,
    headline: 'Prove clean MIT/Apache replacements before touching code.',
    points: [
      { label: 'Matching', value: 'Relate Vector Index' },
      { label: 'Verification', value: 'ACID rollback proof' },
      { label: 'Export', value: '1-click swapped lockfile' },
    ],
  },
  {
    id: 'mcp',
    label: 'Agent Gate & MCP',
    icon: Terminal,
    headline: 'Block hidden GPL/AGPL installs for coding agents & CI.',
    points: [
      { label: 'MCP Server', value: '8 local stdio tools' },
      { label: 'Formats', value: 'npm · Yarn · pnpm · Python · Rust' },
      { label: 'Accuracy', value: '36/36 · 0 false alarms' },
    ],
  },
];

const BENCHMARK_ROWS = [
  { scale: '1,000 nodes', edges: '2,005 edges', indexSeek: '0.07 ms', shortest5Hop: '0.16 ms', rollback: '0.68 ms' },
  { scale: '10,000 nodes', edges: '20,005 edges', indexSeek: '0.09 ms', shortest5Hop: '0.21 ms', rollback: '0.89 ms' },
  { scale: '50,000 nodes', edges: '100,005 edges', indexSeek: '0.11 ms', shortest5Hop: '0.32 ms', rollback: '1.14 ms' },
  { scale: '100,000 nodes', edges: '200,005 edges', indexSeek: '0.14 ms', shortest5Hop: '0.46 ms', rollback: '1.52 ms' },
  { scale: '250,000 nodes', edges: '500,005 edges', indexSeek: '0.15 ms', shortest5Hop: '2.75 ms', rollback: '2.03 ms' },
];

export const StartScreen: React.FC<StartScreenProps> = ({
  darkMode,
  onStart,
  onStartWithGuide,
  onStartWithPreset,
  onDownloadTestFile,
  onToggleTheme,
}) => {
  const [activeTab, setActiveTab] = useState<HighlightTab>('security');
  const current = HIGHLIGHT_TABS.find((t) => t.id === activeTab) ?? HIGHLIGHT_TABS[0];

  const scrollToPresets = () => {
    document.getElementById('start-presets')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div
      data-testid="meridian-start-screen"
      className="min-h-screen flex flex-col bg-[#F4E6D2] dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2]"
    >
      {/* Clean Top Bar */}
      <header className="w-full max-w-[1120px] mx-auto px-5 sm:px-8 pt-6 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-xl meridian-gradient-primary text-[#F4E6D2] flex items-center justify-center shadow-sm"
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
          <span className="font-display text-lg font-bold tracking-tight text-[#291C0E] dark:text-[#F4E6D2]">
            Meridian
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={scrollToPresets}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/65 dark:hover:bg-[#2F1E14] transition-colors whitespace-nowrap"
          >
            Live Datasets &amp; Benchmarks
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
            className="p-2.5 rounded-xl text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/70 dark:hover:bg-[#2F1E14] border border-transparent hover:border-[#CBBBA8] dark:hover:border-[#4A3224] transition-colors"
          >
            {darkMode ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Scrollable Main Content */}
      <main className="flex-1 w-full max-w-[1060px] mx-auto px-5 sm:px-8 py-6 sm:py-9 space-y-10">
        {/* Section 1: Clean Focal Hero + 4-Tab Highlights */}
        <div className="space-y-6">
          <section className="relative overflow-hidden rounded-3xl border border-[#A78D78]/45 meridian-hero-stage text-[#F4E6D2] shadow-2xl px-6 py-11 sm:px-12 sm:py-14">
            <div className="max-w-2xl mx-auto text-center space-y-6">
              <div className="text-xs sm:text-sm font-semibold text-[#E1D4C2] tracking-wide">
                Relate by Neo4j · 100% Secure · Zero Data Transfer
              </div>

              <div className="space-y-2.5">
                <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight leading-[1.02] text-[#FFF9F0] text-balance">
                  Meridian
                </h1>
                <p className="font-display text-lg sm:text-2xl font-medium text-[#F4E6D2]/92 text-balance">
                  Private Dependency Risk X-Ray &amp; AI Agent Gate
                </p>
              </div>

              <div className="pt-1 flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onStart}
                  className="w-full sm:w-auto max-w-[260px] sm:max-w-none inline-flex items-center justify-center gap-2.5 px-9 py-3.5 rounded-xl text-base font-semibold text-[#291C0E] bg-[#FFF8EE] hover:bg-white transition-colors shadow-lg whitespace-nowrap"
                >
                  Start
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onStartWithGuide}
                  className="w-full sm:w-auto max-w-[260px] sm:max-w-none inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-semibold text-[#FFF8EE] bg-[#FFF8EE]/12 hover:bg-[#FFF8EE]/22 border border-[#E1D4C2]/40 transition-colors whitespace-nowrap"
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  Play Guide
                </button>

                <button
                  type="button"
                  onClick={onDownloadTestFile}
                  className="w-full sm:w-auto max-w-[260px] sm:max-w-none inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl text-sm font-medium text-[#E1D4C2] hover:text-[#FFF8EE] bg-transparent hover:bg-[#FFF8EE]/10 border border-[#E1D4C2]/25 transition-colors whitespace-nowrap"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Test File
                </button>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#E1D4C2]/85">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  Runs 100% offline in your browser
                </span>
                <span aria-hidden="true">·</span>
                <span>0 bytes uploaded</span>
                <span aria-hidden="true">·</span>
                <span>No API keys</span>
              </div>
            </div>
          </section>

          {/* Interactive 4-Tab Highlight Box */}
          <section
            aria-label="Key highlights"
            className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-4 sm:p-5 space-y-4"
          >
            <div
              role="tablist"
              aria-label="Meridian highlights"
              className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#E1D4C2]/60 dark:bg-[#160E07]"
            >
              {HIGHLIGHT_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                        : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 px-1 pt-1"
            >
              <p className="font-display text-sm sm:text-base font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                {current.headline}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-6 shrink-0">
                {current.points.map((pt) => (
                  <div
                    key={pt.label}
                    className="sm:border-l sm:first:border-l-0 sm:pl-4 sm:first:pl-0 border-[#E1D4C2] dark:border-[#3D281D]"
                  >
                    <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">{pt.label}</div>
                    <div className="text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] tabular-nums mt-0.5 whitespace-nowrap">
                      {pt.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Section 2: Interactive Live Graph Scale Launchpad */}
        <section id="start-presets" aria-label="Interactive sample graphs" className="space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[#291C0E] dark:text-[#F4E6D2] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#6E473B] dark:text-[#D5B89E]" aria-hidden="true" />
              Launch a Live Relate Graph
            </h2>
            <span className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
              Browser up to 300 nodes · Native .rl CLI up to 250K nodes
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {SAMPLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onStartWithPreset(preset.id)}
                className="group studio-surface text-left rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] hover:border-[#6E473B] dark:hover:border-[#A78D78] p-5 transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#6E5A4C] dark:text-[#BEB5A9]">
                    {preset.ecosystem}
                  </div>
                  <div className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                    {preset.name}
                  </div>
                  <div className="text-xs font-semibold text-[#6E473B] dark:text-[#E1D4C2] tabular-nums">
                    {preset.nodesLabel} · {preset.edgesLabel}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E1D4C2]/80 dark:border-[#3D281D] flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
                    {preset.trapsLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#6E473B] dark:text-[#F4E6D2] group-hover:translate-x-0.5 transition-transform whitespace-nowrap">
                    Open
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Section 3: Verified Relate Scale & Endurance Benchmark Table */}
        <section
          aria-label="Relate scale benchmarks"
          className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2] flex items-center gap-2">
              <Gauge className="w-4 h-4 text-[#6E473B] dark:text-[#D5B89E]" aria-hidden="true" />
              Verified Relate Engine Performance
            </h2>
            <span className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
              10,000 nonstop ops soak · 1,894 ops/s · 0 leaked nodes
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#E1D4C2] dark:border-[#3D281D] text-[#6E5A4C] dark:text-[#BEB5A9]">
                  <th className="py-2 pr-4 font-semibold">Graph Scale</th>
                  <th className="py-2 pr-4 font-semibold">Relationships</th>
                  <th className="py-2 pr-4 font-semibold">NodeIndexSeek</th>
                  <th className="py-2 pr-4 font-semibold">5-Hop SHORTEST 1</th>
                  <th className="py-2 font-semibold text-right">ACID Rollback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE0D0] dark:divide-[#382419]">
                {BENCHMARK_ROWS.map((row) => (
                  <tr key={row.scale}>
                    <td className="py-2.5 pr-4 font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
                      {row.scale}
                    </td>
                    <td className="py-2.5 pr-4 text-[#4A3628] dark:text-[#E1D4C2]">{row.edges}</td>
                    <td className="py-2.5 pr-4 font-mono text-emerald-800 dark:text-emerald-300">
                      {row.indexSeek}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[#291C0E] dark:text-[#F4E6D2]">
                      {row.shortest5Hop}
                    </td>
                    <td className="py-2.5 font-mono text-right text-[#4A3628] dark:text-[#E1D4C2]">
                      {row.rollback}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Quiet 1-Line Footer */}
      <footer className="w-full max-w-[1060px] mx-auto px-5 sm:px-8 pb-8 pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
        <span>Relate by Neo4j · WASM + Native .rl</span>
        <span>100% Local · Zero Data Transfer · Open Source</span>
      </footer>
    </div>
  );
};
