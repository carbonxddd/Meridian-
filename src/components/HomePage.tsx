import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  FileSearch,
  FlaskConical,
  Layers,
  MessageSquare,
  Network,
  Play,
  RotateCcw,
  ShieldCheck,
  TerminalSquare,
  Upload,
} from 'lucide-react';
import { SAMPLE_PRESETS, type SamplePresetId } from '../engine/sampleGraphs';
import type { ActivePage } from '../engine/types';

interface HomePageProps {
  libraryCount: number;
  edgeCount: number;
  strictRiskCount: number;
  projectName: string | null;
  hasCompletedGuide: boolean;
  onNavigate: (page: ActivePage) => void;
  onOpenGuide: () => void;
  onImportProjectFile: (rawText: string, fileName: string) => { error: string | null };
  onLoadRealisticSample: () => void;
  onLoadSamplePreset: (presetId: SamplePresetId) => void;
  onDownloadTestFile: () => void;
}

type InfoTab = 'studio' | 'ask' | 'cypher' | 'privacy';

const WORKSPACE_TABS: Array<{
  id: InfoTab;
  label: string;
  targetPage: ActivePage;
  cta: string;
  icon: React.FC<{ className?: string }>;
  summary: string;
  items: Array<{ k: string; v: string }>;
}> = [
  {
    id: 'studio',
    label: 'Project Map',
    targetPage: 'studio',
    cta: 'Open Map',
    icon: Network,
    summary: 'Trace hidden GPL/AGPL traps & apply proven MIT/Apache swaps.',
    items: [
      { k: 'Detection', v: 'Cypher 25 SHORTEST 1' },
      { k: 'Safe Swaps', v: 'Vector Index + ACID Undo' },
      { k: 'Output', v: '1-click swapped lockfile' },
    ],
  },
  {
    id: 'ask',
    label: 'Health Report',
    targetPage: 'ask',
    cta: 'Open Report',
    icon: MessageSquare,
    summary: 'Offline Q&A, health metrics, and tamper-evident SHA-256 receipts.',
    items: [
      { k: 'Receipt', v: 'Offline SHA-256 seal' },
      { k: 'Questions', v: 'Plain-English local search' },
      { k: 'Export', v: 'Markdown audit + clean file' },
    ],
  },
  {
    id: 'cypher',
    label: 'Agent Gate & Lab',
    targetPage: 'cypher',
    cta: 'Open Lab',
    icon: TerminalSquare,
    summary: 'Gate coding agent installs, diff releases, or run Cypher 25.',
    items: [
      { k: 'Agent Gate', v: 'ACID rollback sandbox' },
      { k: 'Release Diff', v: 'v1 vs v2 regression check' },
      { k: 'Integrations', v: '8 MCP tools · CLI · .rl' },
    ],
  },
  {
    id: 'privacy',
    label: 'Relate & Privacy',
    targetPage: 'studio',
    cta: 'Start Scanning',
    icon: ShieldCheck,
    summary: 'Built on Relate by Neo4j — 100% secure with zero data transfer.',
    items: [
      { k: 'Network', v: '0 bytes uploaded' },
      { k: 'Engine', v: 'Local WASM + Native .rl' },
      { k: 'Scale', v: '250K nodes · 10K ops' },
    ],
  },
];

const SUPPORTED_FORMATS = [
  { name: 'npm', file: 'package-lock.json · package.json' },
  { name: 'Yarn', file: 'yarn.lock (v1 & Berry)' },
  { name: 'pnpm', file: 'pnpm-lock.yaml' },
  { name: 'Python', file: 'requirements.txt' },
  { name: 'Rust', file: 'Cargo.lock' },
];

export const HomePage: React.FC<HomePageProps> = ({
  libraryCount,
  edgeCount,
  strictRiskCount,
  projectName,
  hasCompletedGuide,
  onNavigate,
  onOpenGuide,
  onImportProjectFile,
  onLoadRealisticSample,
  onLoadSamplePreset,
  onDownloadTestFile,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InfoTab>('studio');

  const currentTab = WORKSPACE_TABS.find((t) => t.id === activeTab) ?? WORKSPACE_TABS[0];

  const processFile = async (file: File) => {
    setUploadError(null);
    try {
      const text = await file.text();
      const res = onImportProjectFile(text, file.name);
      if (res.error) {
        setUploadError(res.error);
      }
    } catch {
      setUploadError('Could not read that file. Please try again.');
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processFile(file);
    }
  };

  return (
    <div className="space-y-7 pb-14">
      {/* Section 1: Clean Hero + Private File Drop */}
      <section className="relative overflow-hidden rounded-2xl border border-[#A78D78]/40 meridian-hero-stage text-[#F4E6D2] shadow-xl">
        <div className="relative z-10 px-6 py-8 sm:px-10 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="text-xs font-semibold text-[#E1D4C2]/90">
              Relate by Neo4j · 100% Local · Zero Data Transfer
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.06] text-[#F4E6D2] text-balance">
              Scan hidden risks. Prove safe swaps. Offline.
            </h1>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-[#291C0E] bg-[#F4E6D2] hover:bg-white transition-colors shadow-sm whitespace-nowrap"
              >
                {libraryCount > 0
                  ? `Open ${projectName ?? 'Project'} (${libraryCount})`
                  : 'Open Map'}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onOpenGuide}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-[#F4E6D2] bg-[#F4E6D2]/12 hover:bg-[#F4E6D2]/22 border border-[#E1D4C2]/38 transition-colors whitespace-nowrap"
              >
                {hasCompletedGuide ? (
                  <>
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    Replay Guide
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" aria-hidden="true" />
                    Play Guide
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right side: Private File Drop Box */}
          <div className="lg:col-span-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border p-6 text-center transition-colors space-y-3.5 ${
                isDragging
                  ? 'border-[#F4E6D2] bg-[#6E473B]/45'
                  : 'border-[#A78D78]/45 bg-[#140C06]/72 hover:border-[#E1D4C2]/65'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.txt,.lock,.yaml,.yml"
                onChange={handleFilePick}
                aria-label="Choose a project file from your computer"
                className="hidden"
              />

              <div className="mx-auto w-10 h-10 rounded-xl bg-[#6E473B]/75 border border-[#E1D4C2]/35 text-[#F4E6D2] flex items-center justify-center">
                <FileSearch className="w-5 h-5" aria-hidden="true" />
              </div>

              <div className="space-y-0.5">
                <div className="text-base font-semibold text-[#F4E6D2]">Drop lockfile here</div>
                <div className="text-xs text-[#E1D4C2]/78">
                  npm · Yarn · pnpm · Python · Rust
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-[#291C0E] bg-[#F4E6D2] hover:bg-white transition-colors shadow-sm"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Choose File
                </button>
                <button
                  type="button"
                  onClick={onLoadRealisticSample}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-[#F4E6D2] bg-[#F4E6D2]/12 hover:bg-[#F4E6D2]/22 border border-[#E1D4C2]/35 transition-colors"
                >
                  <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                  Sample Storefront
                </button>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onDownloadTestFile}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#E1D4C2]/85 hover:text-white underline underline-offset-4 transition-colors"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  Download sample lockfile
                </button>
              </div>

              {uploadError && (
                <p className="text-xs text-amber-200 bg-amber-950/60 border border-amber-400/40 rounded-lg px-3 py-2 text-left">
                  {uploadError}
                </p>
              )}

              <div className="pt-2 border-t border-[#A78D78]/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#E1D4C2]/80">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  100% private · 0 uploads
                </span>
                <span className="tabular-nums whitespace-nowrap">
                  {libraryCount > 0
                    ? `${libraryCount} libs · ${edgeCount} links${
                        strictRiskCount > 0 ? ` · ${strictRiskCount} strict` : ''
                      }`
                    : 'Ready offline'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Interactive 4-Tab Workspace Box */}
      <section
        aria-label="Workspaces and capabilities"
        className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-5"
      >
        <div
          role="tablist"
          aria-label="Workspace overview tabs"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#E1D4C2]/60 dark:bg-[#160E07]"
        >
          {WORKSPACE_TABS.map((tab) => {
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
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 px-1"
        >
          <div className="space-y-3 flex-1">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#291C0E] dark:text-[#F4E6D2]">
              {currentTab.summary}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-5">
              {currentTab.items.map((item) => (
                <div
                  key={item.k}
                  className="sm:border-l sm:first:border-l-0 sm:pl-4 sm:first:pl-0 border-[#E1D4C2] dark:border-[#3D281D]"
                >
                  <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">{item.k}</div>
                  <div className="text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] mt-0.5">
                    {item.v}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate(currentTab.targetPage)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity shadow-sm whitespace-nowrap shrink-0"
          >
            {currentTab.cta}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Section 3: One-Click Graph Scale Presets (14 -> 65 -> 180 Nodes) */}
      <section aria-label="Interactive sample graph scales" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#6E473B] dark:text-[#D5B89E]" aria-hidden="true" />
            Test Live Graph Scale
          </h2>
          <span className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
            Click any scale to inspect nodes, edges, and buried traps in Relate
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {SAMPLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onLoadSamplePreset(preset.id)}
              className="group studio-surface text-left rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] hover:border-[#6E473B] dark:hover:border-[#A78D78] p-5 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-1">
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
                  Load
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section 4: Supported Lockfiles & Native CLI Strip */}
      <section
        aria-label="Supported ecosystems"
        className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2]">
            Supported Lockfiles (Zero Network · Offline SPDX Catalog)
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('cypher')}
            className="text-xs font-semibold text-[#6E473B] dark:text-[#F4E6D2] hover:underline whitespace-nowrap"
          >
            Connect MCP &amp; CLI →
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {SUPPORTED_FORMATS.map((fmt) => (
            <div
              key={fmt.name}
              className="rounded-xl border border-[#E1D4C2] dark:border-[#3D281D] bg-[#F4E6D2]/40 dark:bg-[#1A1008] px-3.5 py-2.5"
            >
              <div className="text-xs font-bold text-[#291C0E] dark:text-[#F4E6D2]">{fmt.name}</div>
              <div className="text-[11px] font-mono text-[#6E5A4C] dark:text-[#BEB5A9] mt-0.5 truncate">
                {fmt.file}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
