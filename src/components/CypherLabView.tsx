import React, { useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  GitCompareArrows,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Upload,
} from 'lucide-react';
import type {
  PreInstallGateRequest,
  PreInstallGateResult,
} from '../engine/agentGate';
import { formatCellValue } from '../engine/graphModel';
import {
  RELEASE_DIFF_SAMPLE_AFTER,
  RELEASE_DIFF_SAMPLE_BEFORE,
  type ReleaseDiffReport,
} from '../engine/releaseDiff';
import { AUDIT_QUERIES } from '../engine/riskAudit';
import type { RelatePlanOperator, RelateQueryResult } from '../engine/types';

interface CypherLabViewProps {
  query: string;
  lastResult: RelateQueryResult | null;
  lastPlan: RelateQueryResult | null;
  nodeCount: number;
  edgeCount: number;
  inTransaction: boolean;
  onChangeQuery: (q: string) => void;
  onRunQuery: (q: string) => void;
  onClassifyQuery: (q: string) => void;
  onImportScript: (script: string) => {
    statementsRun: number;
    error: string | null;
    bookmark: string | null;
  };
  onImportProjectFile: (rawText: string, fileName: string) => { error: string | null };
  onExportScript: () => void;
  onRunPreInstallGate: (req: PreInstallGateRequest) => PreInstallGateResult;
  onRunReleaseDiff: (
    beforeRaw: string,
    beforeFileName: string,
    afterRaw: string,
    afterFileName: string
  ) => Promise<ReleaseDiffReport>;
  onViewInStudio: () => void;
}

type LabTab = 'agent' | 'diff' | 'cypher';

const RISK_AUDIT_SHORTCUTS = [
  {
    id: 'strict-licenses',
    label: 'Find hidden license risks',
    cypher: AUDIT_QUERIES.strictLicenses,
  },
  {
    id: 'duplicate-versions',
    label: 'Find duplicate versions',
    cypher: AUDIT_QUERIES.duplicateVersions,
  },
  {
    id: 'weak-spots',
    label: 'Rank biggest weak spots',
    cypher: AUDIT_QUERIES.weakSpots,
  },
  {
    id: 'circular-loops',
    label: 'Find circular loops',
    cypher: AUDIT_QUERIES.circularLoops,
  },
  {
    id: 'all-libraries',
    label: 'List all libraries',
    cypher:
      'MATCH (n)\nRETURN n.name AS library, n.license AS license, n.licenseRisk AS risk\nLIMIT 60',
  },
];

const AGENT_GATE_PRESETS: Array<{
  id: string;
  label: string;
  request: PreInstallGateRequest;
}> = [
  {
    id: 'hidden-agpl-wrapper',
    label: 'MIT wrapper hiding AGPL core',
    request: {
      packageName: 'smart-report-exporter',
      version: '1.2.0',
      license: 'MIT',
      transitiveDeps: [
        { name: 'hidden-agpl-renderer', version: '0.4.0', license: 'AGPL-3.0-only' },
      ],
    },
  },
  {
    id: 'python-mysqlclient',
    label: 'Python mysqlclient (offline catalog)',
    request: {
      packageName: 'mysqlclient',
      version: '2.2.4',
    },
  },
  {
    id: 'safe-zod',
    label: 'Permissive zod (MIT)',
    request: {
      packageName: 'zod',
      version: '3.23.8',
      license: 'MIT',
    },
  },
];

const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "meridian-relate": {
      "command": "npx",
      "args": [
        "tsx", "mcp/meridian-mcp.ts",
        "--persist", "./meridian-audit.rl",
        "--zero-leak"
      ]
    }
  }
}`;

const MCP_TOOLS: Array<{ name: string; role: string }> = [
  { name: 'scan_project_manifest', role: 'Cypher 25 SHORTEST 1 audit + SHA-256 receipt + .rl log' },
  { name: 'pre_install_license_gate', role: 'ACID rollback sandbox before agent installs' },
  { name: 'prove_compliant_swap', role: 'Vector Index + ACID proof for MIT/Apache swap' },
  { name: 'simulate_cut_point', role: 'Reversible blast-radius test for a removal' },
  { name: 'export_clean_manifest', role: 'Strip risks or apply proven safe swap in place' },
  { name: 'diff_manifest_releases', role: 'Release-to-release regression diff (v1 vs v2)' },
  { name: 'verify_compliance_receipt', role: 'Offline SHA-256 tamper verification' },
  { name: 'query_relate_cypher', role: 'Read-only Cypher 25 on manifest or native .rl file' },
];

const PlanNodeTree: React.FC<{ op: RelatePlanOperator; depth?: number }> = ({
  op,
  depth = 0,
}) => (
  <div className={depth > 0 ? 'ml-4 pl-3 border-l border-[#CBBBA8] dark:border-[#4A3224]' : ''}>
    <div className="py-1.5 text-xs">
      <span className="font-mono font-semibold text-[#6E473B] dark:text-[#F4E6D2]">
        {op.operator}
      </span>
      {op.details && (
        <span className="ml-2 text-[#6E5A4C] dark:text-[#BEB5A9] font-mono text-[11px]">
          {op.details}
        </span>
      )}
    </div>
    {op.children?.map((child, idx) => (
      <PlanNodeTree key={`${child.operator}-${idx}`} op={child} depth={depth + 1} />
    ))}
  </div>
);

export const CypherLabView: React.FC<CypherLabViewProps> = ({
  query,
  lastResult,
  lastPlan,
  nodeCount,
  edgeCount,
  inTransaction,
  onChangeQuery,
  onRunQuery,
  onClassifyQuery,
  onImportScript,
  onImportProjectFile,
  onExportScript,
  onRunPreInstallGate,
  onRunReleaseDiff,
  onViewInStudio,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const diffBeforeInputRef = useRef<HTMLInputElement | null>(null);
  const diffAfterInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<LabTab>('agent');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Live Relate ACID Pre-Install Agent Gate state
  const [gatePkg, setGatePkg] = useState('smart-report-exporter');
  const [gateLicense, setGateLicense] = useState('MIT');
  const [gateTransitivePkg, setGateTransitivePkg] = useState('hidden-agpl-renderer');
  const [gateTransitiveLicense, setGateTransitiveLicense] = useState('AGPL-3.0-only');
  const [gateResult, setGateResult] = useState<PreInstallGateResult | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [mcpSubTab, setMcpSubTab] = useState<'config' | 'tools' | 'cli'>('config');

  // Release-to-Release Diff state
  const [diffBeforeFile, setDiffBeforeFile] = useState<{ name: string; raw: string } | null>(null);
  const [diffAfterFile, setDiffAfterFile] = useState<{ name: string; raw: string } | null>(null);
  const [diffReport, setDiffReport] = useState<ReleaseDiffReport | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffRunning, setDiffRunning] = useState(false);

  const runReleaseDiffAction = async (
    beforeRaw: string,
    beforeName: string,
    afterRaw: string,
    afterName: string
  ) => {
    setDiffError(null);
    setDiffRunning(true);
    try {
      const report = await onRunReleaseDiff(beforeRaw, beforeName, afterRaw, afterName);
      setDiffReport(report);
    } catch (err: unknown) {
      setDiffError(err instanceof Error ? err.message : 'Unable to compare manifests.');
    } finally {
      setDiffRunning(false);
    }
  };

  const handleRunGate = (overrideReq?: PreInstallGateRequest) => {
    const req: PreInstallGateRequest =
      overrideReq ?? {
        packageName: gatePkg,
        version: '1.0.0',
        license: gateLicense.trim() || undefined,
        transitiveDeps: gateTransitivePkg.trim()
          ? [
              {
                name: gateTransitivePkg.trim(),
                version: '0.4.0',
                license: gateTransitiveLicense.trim() || undefined,
              },
            ]
          : [],
      };
    const result = onRunPreInstallGate(req);
    setGateResult(result);
  };

  const handleApplyPreset = (preset: (typeof AGENT_GATE_PRESETS)[number]) => {
    setGatePkg(preset.request.packageName);
    setGateLicense(preset.request.license ?? '');
    const dep = preset.request.transitiveDeps?.[0];
    setGateTransitivePkg(dep?.name ?? '');
    setGateTransitiveLicense(dep?.license ?? '');
    handleRunGate(preset.request);
  };

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(MCP_CONFIG_SNIPPET);
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      setCopiedMcp(false);
    }
  };

  const processLabFile = async (file: File) => {
    const text = await file.text();
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.cypher') || lower.endsWith('.cql')) {
      const res = onImportScript(text);
      if (res.error) {
        setImportStatus(`Could not import that backup: ${res.error}`);
      } else {
        setImportStatus(
          `Loaded saved map "${file.name}" (${res.statementsRun} commands applied).`
        );
      }
      return;
    }

    const res = onImportProjectFile(text, file.name);
    if (res.error) {
      setImportStatus(`Could not read "${file.name}": ${res.error}`);
    } else {
      setImportStatus(`Loaded project "${file.name}" locally into Relate by Neo4j.`);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processLabFile(file);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processLabFile(file);
    }
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Structured Lab Header + Clean 2-Tab Switcher */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`studio-surface rounded-2xl border px-5 py-4 space-y-4 transition-colors ${
          isDragging
            ? 'border-[#6E473B] dark:border-[#E1D4C2] bg-[#F4E6D2] dark:bg-[#2F1E14]'
            : 'border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-[#291C0E] dark:text-[#F4E6D2]">
              Agent Gate &amp; Cypher Lab
            </h1>
            <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9] mt-0.5 tabular-nums">
              Relate by Neo4j · {nodeCount} items · {edgeCount} links · 0 bytes uploaded
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".cypher,.cql,.json,.lock,.yaml,.yml,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Load File / Backup
            </button>
            <button
              type="button"
              onClick={onExportScript}
              disabled={nodeCount === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] disabled:opacity-45 border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Save Map Backup
            </button>
          </div>
        </div>

        {/* Clean Segmented Tabs — Keeps Each Workspace Focused & Uncluttered */}
        <div
          role="tablist"
          aria-label="Lab workspaces"
          className="pt-3 border-t border-[#E1D4C2] dark:border-[#3D281D] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="inline-flex p-1 rounded-xl bg-[#E1D4C2]/65 dark:bg-[#160E07] gap-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'agent'}
              onClick={() => setActiveTab('agent')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'agent'
                  ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                  : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              AI Agent Gate &amp; MCP
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'diff'}
              onClick={() => setActiveTab('diff')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'diff'
                  ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                  : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
              }`}
            >
              <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
              Release Diff
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cypher'}
              onClick={() => setActiveTab('cypher')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'cypher'
                  ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                  : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              Cypher 25 &amp; Query Plans
            </button>
          </div>

          <span className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
            0 bytes uploaded · Everything runs inside local Relate WebAssembly
          </span>
        </div>
      </div>

      {importStatus && (
        <div className="px-4 py-2.5 rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] text-xs text-[#291C0E] dark:text-[#F4E6D2]">
          {importStatus}
        </div>
      )}

      {/* TAB 1: AI Agent Pre-Install Gate + Local MCP & CLI Setup */}
      {activeTab === 'agent' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section
            aria-label="AI Agent Pre-Install License Gate"
            className="lg:col-span-7 studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2] flex items-center gap-2">
                <ShieldCheck
                  className="w-4 h-4 text-[#6E473B] dark:text-[#E1D4C2]"
                  aria-hidden="true"
                />
                AI Agent Pre-Install Gate
              </h2>
              <span className="text-[11px] font-medium text-[#6E5A4C] dark:text-[#BEB5A9]">
                Relate ACID Rollback
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#6E5A4C] dark:text-[#BEB5A9]">
                Try live preset:
              </span>
              {AGENT_GATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={inTransaction}
                  onClick={() => handleApplyPreset(preset)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] disabled:opacity-45 border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#4A3628] dark:text-[#D5C3B0]">
                  Candidate package
                </span>
                <input
                  type="text"
                  value={gatePkg}
                  onChange={(e) => setGatePkg(e.target.value)}
                  placeholder="e.g. smart-report-exporter"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-[#FFFDF9] dark:bg-[#1A1008] text-[#291C0E] dark:text-[#F4E6D2] border border-[#CBBBA8] dark:border-[#4A3224] focus:outline-none focus:ring-2 focus:ring-[#A78D78]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#4A3628] dark:text-[#D5C3B0]">
                  License (optional — uses offline catalog)
                </span>
                <input
                  type="text"
                  value={gateLicense}
                  onChange={(e) => setGateLicense(e.target.value)}
                  placeholder="MIT, GPL-3.0-only, or leave blank"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-[#FFFDF9] dark:bg-[#1A1008] text-[#291C0E] dark:text-[#F4E6D2] border border-[#CBBBA8] dark:border-[#4A3224] focus:outline-none focus:ring-2 focus:ring-[#A78D78]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#4A3628] dark:text-[#D5C3B0]">
                  Hidden sub-dependency (optional)
                </span>
                <input
                  type="text"
                  value={gateTransitivePkg}
                  onChange={(e) => setGateTransitivePkg(e.target.value)}
                  placeholder="e.g. hidden-agpl-renderer"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-[#FFFDF9] dark:bg-[#1A1008] text-[#291C0E] dark:text-[#F4E6D2] border border-[#CBBBA8] dark:border-[#4A3224] focus:outline-none focus:ring-2 focus:ring-[#A78D78]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-[#4A3628] dark:text-[#D5C3B0]">
                  Sub-dependency license
                </span>
                <input
                  type="text"
                  value={gateTransitiveLicense}
                  onChange={(e) => setGateTransitiveLicense(e.target.value)}
                  placeholder="e.g. AGPL-3.0-only"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-[#FFFDF9] dark:bg-[#1A1008] text-[#291C0E] dark:text-[#F4E6D2] border border-[#CBBBA8] dark:border-[#4A3224] focus:outline-none focus:ring-2 focus:ring-[#A78D78]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={inTransaction || !gatePkg.trim()}
                onClick={() => handleRunGate()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 disabled:opacity-45 shadow-sm"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Test Agent Install (ACID Rollback)
              </button>
              {inTransaction && (
                <span className="text-[11px] text-amber-800 dark:text-amber-300">
                  Finish or undo your active Safe Test on the Map first.
                </span>
              )}
            </div>

            {gateResult && (
              <div
                data-testid="agent-gate-verdict"
                className={`rounded-xl border p-4 space-y-2 ${
                  gateResult.verdict === 'BLOCK'
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40'
                    : gateResult.verdict === 'REVIEW'
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35'
                      : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/35'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                      gateResult.verdict === 'BLOCK'
                        ? 'text-rose-800 dark:text-rose-200'
                        : gateResult.verdict === 'REVIEW'
                          ? 'text-amber-900 dark:text-amber-200'
                          : 'text-emerald-900 dark:text-emerald-200'
                    }`}
                  >
                    {gateResult.verdict === 'BLOCK' ? (
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    Gate Verdict: {gateResult.verdict}
                  </span>
                  <span className="text-[11px] font-mono text-[#4A3628] dark:text-[#D5C3B0] tabular-nums">
                    ACID Rollback: {gateResult.rolledBackCleanly ? 'Verified' : 'Pending'} (
                    {gateResult.nodesBefore} → {gateResult.nodesAfterRollback} nodes ·{' '}
                    {gateResult.elapsedMs} ms)
                  </span>
                </div>

                <p className="text-xs text-[#291C0E] dark:text-[#F4E6D2] leading-relaxed">
                  {gateResult.summary}
                </p>

                {gateResult.proofChain.length > 0 && (
                  <div className="text-[11px] font-mono text-[#4A3628] dark:text-[#E1D4C2] pt-1.5 border-t border-current/10">
                    Proof chain: {gateResult.proofChain.join(' → ')}
                  </div>
                )}

                <p className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                  {gateResult.recommendation}
                </p>
              </div>
            )}
          </section>

          {/* Right Column: Tabbed MCP Config / 8 Tools / CLI & .rl Box */}
          <section
            aria-label="MCP Server and CLI Integration"
            className="lg:col-span-5 studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2] flex items-center gap-2">
                <Terminal
                  className="w-4 h-4 text-[#6E473B] dark:text-[#E1D4C2]"
                  aria-hidden="true"
                />
                MCP &amp; CLI
              </h2>
              <button
                type="button"
                onClick={handleCopyMcp}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] shrink-0"
              >
                {copiedMcp ? (
                  <>
                    <Check className="w-3 h-3" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" aria-hidden="true" />
                    Copy MCP
                  </>
                )}
              </button>
            </div>

            <div
              role="tablist"
              aria-label="MCP and CLI details"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#E1D4C2]/60 dark:bg-[#160E07]"
            >
              {(
                [
                  { id: 'config', label: 'MCP Config' },
                  { id: 'tools', label: '8 Tools' },
                  { id: 'cli', label: 'CLI & .rl' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={mcpSubTab === t.id}
                  onClick={() => setMcpSubTab(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    mcpSubTab === t.id
                      ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                      : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {mcpSubTab === 'config' && (
              <div className="space-y-2">
                <pre className="p-3 rounded-xl font-mono text-[11px] bg-[#1A1008] text-[#F4E6D2] border border-[#5C3E2E] overflow-x-auto leading-relaxed">
                  {MCP_CONFIG_SNIPPET}
                </pre>
                <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                  Claude Code · Cursor · Local stdio · --zero-leak
                </div>
              </div>
            )}

            {mcpSubTab === 'tools' && (
              <ul className="divide-y divide-[#E1D4C2]/80 dark:divide-[#3D281D] border-t border-b border-[#E1D4C2]/80 dark:border-[#3D281D]">
                {MCP_TOOLS.map((tool) => (
                  <li
                    key={tool.name}
                    className="py-1.5 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-3"
                  >
                    <code className="font-mono text-[11px] font-semibold text-[#6E473B] dark:text-[#F4E6D2] shrink-0">
                      {tool.name}
                    </code>
                    <span className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9] sm:text-right">
                      {tool.role}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {mcpSubTab === 'cli' && (
              <div className="p-3 rounded-xl font-mono text-[11px] bg-[#1A1008] text-[#F4E6D2] border border-[#5C3E2E] space-y-1.5 overflow-x-auto leading-relaxed">
                <div>npm run verify:judge</div>
                <div>npm run -s cli -- ingest ./package-lock.json --out ./app.rl</div>
                <div>npm run -s cli -- swap sample-test-project-lock.json document-layout --apply</div>
                <div>npm run bench:scale &amp;&amp; npm run bench:endurance</div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Release-to-Release Time-Travel Dependency Diff */}
      {activeTab === 'diff' && (
        <div className="space-y-5">
          <section
            aria-label="Release-to-Release Dependency Diff"
            className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2] flex items-center gap-2">
                  <GitCompareArrows
                    className="w-4 h-4 text-[#6E473B] dark:text-[#E1D4C2]"
                    aria-hidden="true"
                  />
                  Release Diff
                </h2>
                <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9] mt-0.5">
                  Compare v1 vs v2 in isolated Relate graphs · 0 uploads
                </p>
              </div>

              <button
                type="button"
                data-testid="run-preset-release-diff-btn"
                disabled={diffRunning}
                onClick={() => {
                  setDiffBeforeFile({
                    name: 'northstar-v1.0-clean-lock.json',
                    raw: RELEASE_DIFF_SAMPLE_BEFORE,
                  });
                  setDiffAfterFile({
                    name: 'northstar-v1.1-agent-pr-lock.json',
                    raw: RELEASE_DIFF_SAMPLE_AFTER,
                  });
                  void runReleaseDiffAction(
                    RELEASE_DIFF_SAMPLE_BEFORE,
                    'northstar-v1.0-clean-lock.json',
                    RELEASE_DIFF_SAMPLE_AFTER,
                    'northstar-v1.1-agent-pr-lock.json'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 disabled:opacity-45 shadow-sm whitespace-nowrap"
              >
                <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
                {diffRunning ? 'Comparing in Relate…' : 'Compare Clean v1.0 vs. Agent PR v1.1'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl border border-[#D8C9B8] dark:border-[#4A3224] bg-[#F4E6D2]/40 dark:bg-[#1A1008] p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#6E5A4C] dark:text-[#BEB5A9]">
                    Baseline Release (v1)
                  </div>
                  <div className="text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] truncate mt-0.5">
                    {diffBeforeFile?.name ?? 'No baseline file chosen yet'}
                  </div>
                </div>
                <input
                  ref={diffBeforeInputRef}
                  type="file"
                  accept=".json,.lock,.yaml,.yml,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setDiffBeforeFile({ name: f.name, raw: await f.text() });
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => diffBeforeInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] border border-[#CBBBA8] dark:border-[#5C3E2E] shrink-0"
                >
                  Choose v1
                </button>
              </div>

              <div className="rounded-xl border border-[#D8C9B8] dark:border-[#4A3224] bg-[#F4E6D2]/40 dark:bg-[#1A1008] p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#6E5A4C] dark:text-[#BEB5A9]">
                    Candidate PR / Release (v2)
                  </div>
                  <div className="text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] truncate mt-0.5">
                    {diffAfterFile?.name ?? 'No candidate file chosen yet'}
                  </div>
                </div>
                <input
                  ref={diffAfterInputRef}
                  type="file"
                  accept=".json,.lock,.yaml,.yml,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setDiffAfterFile({ name: f.name, raw: await f.text() });
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => diffAfterInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] border border-[#CBBBA8] dark:border-[#5C3E2E] shrink-0"
                >
                  Choose v2
                </button>
              </div>
            </div>

            {diffBeforeFile && diffAfterFile && (
              <div>
                <button
                  type="button"
                  disabled={diffRunning}
                  onClick={() =>
                    void runReleaseDiffAction(
                      diffBeforeFile.raw,
                      diffBeforeFile.name,
                      diffAfterFile.raw,
                      diffAfterFile.name
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/70 dark:bg-[#332116] hover:bg-[#E1D4C2] border border-[#CBBBA8] dark:border-[#5C3E2E]"
                >
                  Run Relate Diff on Selected Files
                </button>
              </div>
            )}

            {diffError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/45 border border-rose-300 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                {diffError}
              </div>
            )}

            {diffReport && (
              <div
                data-testid="release-diff-result"
                className={`rounded-xl border p-4 space-y-3.5 ${
                  diffReport.verdict === 'REGRESSION'
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50/75 dark:bg-rose-950/35'
                    : diffReport.verdict === 'IMPROVED'
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/75 dark:bg-emerald-950/35'
                      : 'border-[#CBBBA8] dark:border-[#4A3224] bg-[#F4E6D2]/50 dark:bg-[#1A1008]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-bold ${
                      diffReport.verdict === 'REGRESSION'
                        ? 'text-rose-800 dark:text-rose-200'
                        : diffReport.verdict === 'IMPROVED'
                          ? 'text-emerald-900 dark:text-emerald-200'
                          : 'text-[#291C0E] dark:text-[#F4E6D2]'
                    }`}
                  >
                    {diffReport.verdict === 'REGRESSION' ? (
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    Verdict: {diffReport.verdict} — {diffReport.plainEnglishHeadline}
                  </span>
                  <span className="text-[11px] font-mono text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
                    +{diffReport.addedLibraries.length} added · -{diffReport.removedLibraries.length}{' '}
                    removed · {diffReport.elapsedMs} ms
                  </span>
                </div>

                <p className="text-xs text-[#291C0E] dark:text-[#F4E6D2] leading-relaxed">
                  {diffReport.plainEnglishVerdict}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                  <div className="rounded-lg border border-current/10 bg-white/55 dark:bg-[#24170E]/70 px-3 py-2">
                    <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">Libraries</div>
                    <div className="font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                      {diffReport.before.totalLibraries} → {diffReport.after.totalLibraries}
                    </div>
                  </div>
                  <div className="rounded-lg border border-current/10 bg-white/55 dark:bg-[#24170E]/70 px-3 py-2">
                    <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                      Strict Traps
                    </div>
                    <div className="font-bold text-rose-700 dark:text-rose-300">
                      {diffReport.before.strictLicenseCount} → {diffReport.after.strictLicenseCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-current/10 bg-white/55 dark:bg-[#24170E]/70 px-3 py-2">
                    <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                      Review Risks
                    </div>
                    <div className="font-bold text-amber-800 dark:text-amber-300">
                      {diffReport.before.reviewLicenseCount} → {diffReport.after.reviewLicenseCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-current/10 bg-white/55 dark:bg-[#24170E]/70 px-3 py-2">
                    <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                      Circular Loops
                    </div>
                    <div className="font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                      {diffReport.before.circularLoopCount} → {diffReport.after.circularLoopCount}
                    </div>
                  </div>
                </div>

                {diffReport.newStrictTraps.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-current/10">
                    <div className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
                      Newly Introduced Strict Traps (Cypher 25 SHORTEST 1 Proof)
                    </div>
                    {diffReport.newStrictTraps.map((trap) => (
                      <div
                        key={trap.targetName}
                        className="rounded-lg bg-white/70 dark:bg-[#1A1008]/90 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs space-y-1"
                      >
                        <div className="font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
                          {trap.title}
                        </div>
                        {trap.pathNames.length > 1 && (
                          <div className="font-mono text-[11px] text-[#4A3628] dark:text-[#E1D4C2]">
                            Chain: {trap.pathNames.join(' → ')}
                          </div>
                        )}
                        <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                          Culprit direct dependency:{' '}
                          <strong className="text-[#291C0E] dark:text-[#F4E6D2]">
                            {trap.culpritDirectPackage ?? 'Direct'}
                          </strong>
                          {trap.recommendedCutPoint && (
                            <>
                              {' '}
                              · Cleanest cut-point:{' '}
                              <strong className="text-[#291C0E] dark:text-[#F4E6D2]">
                                {trap.recommendedCutPoint}
                              </strong>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {diffReport.newCircularLoops.length > 0 && (
                  <div className="text-xs text-[#4A3628] dark:text-[#E1D4C2]">
                    <strong>New circular loops:</strong> {diffReport.newCircularLoops.join(' · ')}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Cypher 25 Editor, Results Table & db.classify() Query Plan */}
      {activeTab === 'cypher' && (
        <div className="space-y-5">
          <div className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#6E5A4C] dark:text-[#BEB5A9]">
                One-click Relate Cypher 25 checks:
              </span>
              {RISK_AUDIT_SHORTCUTS.map((helper) => (
                <button
                  key={helper.id}
                  type="button"
                  onClick={() => {
                    onChangeQuery(helper.cypher);
                    onRunQuery(helper.cypher);
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/60 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors"
                >
                  {helper.label}
                </button>
              ))}
            </div>

            <label htmlFor="cypher-editor" className="sr-only">
              Relate Cypher query editor
            </label>
            <textarea
              id="cypher-editor"
              rows={5}
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              spellCheck={false}
              className="w-full p-4 rounded-xl font-mono text-xs sm:text-sm bg-[#1A1008] text-[#F4E6D2] border border-[#5C3E2E] focus:outline-none focus:ring-2 focus:ring-[#A78D78]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRunQuery(query)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 shadow-sm"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Run Search
                </button>
                <button
                  type="button"
                  onClick={() => onClassifyQuery(query)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors"
                >
                  Inspect Execution Plan
                </button>
              </div>

              {lastResult && lastResult.matchedNodeIds.length > 0 && (
                <button
                  type="button"
                  onClick={onViewInStudio}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#6E473B] dark:text-[#F4E6D2] hover:underline"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  Highlight {lastResult.matchedNodeIds.length} items on Project Map
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div
              className={`${
                lastPlan?.plan ? 'lg:col-span-8' : 'lg:col-span-12'
              } studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 overflow-hidden`}
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E1D4C2] dark:border-[#3D281D]">
                <h2 className="font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                  Search Results
                </h2>
                {lastResult && !lastResult.error && (
                  <span className="text-xs font-mono text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
                    {lastResult.rows.length} {lastResult.rows.length === 1 ? 'row' : 'rows'} ·{' '}
                    {lastResult.elapsedMs.toFixed(2)} ms
                  </span>
                )}
              </div>

              {!lastResult ? (
                <p className="py-8 text-center text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
                  Choose one of the quick checks above or click Run Search to query your live Relate
                  graph.
                </p>
              ) : lastResult.error ? (
                <div className="mt-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-mono text-rose-700 dark:text-rose-300">
                  {lastResult.error}
                </div>
              ) : lastResult.rows.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
                  Your search completed cleanly with zero matching items.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E1D4C2] dark:border-[#3D281D] text-[#6E5A4C] dark:text-[#BEB5A9] font-mono">
                        {lastResult.columns.map((col) => (
                          <th key={col} className="py-2 pr-4 font-semibold">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EBE0D0] dark:divide-[#382419]">
                      {lastResult.rows.map((row, idx) => (
                        <tr key={idx}>
                          {lastResult.columns.map((col) => (
                            <td
                              key={col}
                              className="py-2 pr-4 text-[#291C0E] dark:text-[#F4E6D2] align-top"
                            >
                              {formatCellValue(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {lastPlan?.plan && (
              <div
                data-testid="relate-plan-card"
                className="lg:col-span-4 studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5"
              >
                <div className="pb-3 border-b border-[#E1D4C2] dark:border-[#3D281D] flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                    Relate Execution Plan
                  </h2>
                  {lastPlan.queryType && (
                    <span className="text-[11px] font-mono font-semibold text-[#6E473B] dark:text-[#D5B89E]">
                      {lastPlan.queryType === 'r'
                        ? 'Read-Only'
                        : lastPlan.queryType === 'w'
                          ? 'Write'
                          : lastPlan.queryType === 'rw'
                            ? 'Read & Write'
                            : lastPlan.queryType === 's'
                              ? 'Schema'
                              : lastPlan.queryType}
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <PlanNodeTree op={lastPlan.plan.root} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Scrollable Native .rl Stores & Scale Proof Reference */}
      <section
        aria-label="Committed native Relate stores"
        className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2]">
            Native Relate .rl Stores &amp; Verified Scale
          </h2>
          <span className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
            250K nodes / 500K edges · 0.15 ms NodeIndexSeek · 10K nonstop ops
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              file: 'data/northstar_storefront.rl',
              meta: '14 nodes · 19 edges · 4-hop GPL trap',
              cmd: 'relate -d data/northstar_storefront.rl --read-only',
            },
            {
              file: 'data/meridian_real_lockfile.rl',
              meta: '147 real npm packages · 0 strict',
              cmd: 'relate -d data/meridian_real_lockfile.rl --read-only',
            },
            {
              file: 'data/enterprise_supply_chain.rl',
              meta: '501 nodes · 2 deep strict traps',
              cmd: 'relate -d data/enterprise_supply_chain.rl --read-only',
            },
          ].map((store) => (
            <div
              key={store.file}
              className="rounded-xl border border-[#E1D4C2] dark:border-[#3D281D] bg-[#F4E6D2]/40 dark:bg-[#1A1008] p-3.5 space-y-1.5"
            >
              <div className="font-mono text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] truncate">
                {store.file}
              </div>
              <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
                {store.meta}
              </div>
              <div className="font-mono text-[10px] text-[#6E473B] dark:text-[#D5B89E] pt-1 truncate">
                {store.cmd}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

