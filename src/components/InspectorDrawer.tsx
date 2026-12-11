import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  FlaskConical,
  GitBranch,
  Layers,
  Plus,
  Route,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getFriendlyCategoryName } from '../engine/dependencyParser';
import { getLabelColor } from '../engine/graphModel';
import type {
  AuditFinding,
  LibraryAppTraceResult,
  ProjectRiskReport,
} from '../engine/riskAudit';
import type { CounterfactualSwapProof } from '../engine/swapProver';
import type { GraphEdge, GraphNode } from '../engine/types';

interface InspectorDrawerProps {
  node: GraphNode | null;
  allNodes: GraphNode[];
  edges: GraphEdge[];
  riskReport: ProjectRiskReport;
  isStagedInTx: boolean;
  inTransaction: boolean;
  onClose: () => void;
  onSelectNode: (nodeId: number) => void;
  onSelectFinding: (finding: AuditFinding) => void;
  onTraceNeighborhood: (node: GraphNode, hops: number) => void;
  onTraceFromApp: (node: GraphNode) => LibraryAppTraceResult;
  onFindPath: (fromNode: GraphNode, toNode: GraphNode) => void;
  onTestRemoveLibrary: (node: GraphNode) => void;
  onProveSafeSwap: (finding: AuditFinding) => CounterfactualSwapProof;
  onApplySafeSwapExport: (finding: AuditFinding, proof: CounterfactualSwapProof) => void;
  onClearAllRisks: () => void;
  onExportCleanFile: () => void;
  sourceFileName: string | null;
  onOpenAddModal: (preselectedNodeId?: number) => void;
  onDeleteNode: (node: GraphNode) => void;
}

type RiskFilter = 'all' | 'strict' | 'review' | 'safe';

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  node,
  allNodes,
  edges,
  riskReport,
  isStagedInTx,
  inTransaction,
  onClose,
  onSelectNode,
  onSelectFinding,
  onTraceNeighborhood,
  onTraceFromApp,
  onFindPath,
  onTestRemoveLibrary,
  onProveSafeSwap,
  onApplySafeSwapExport,
  onClearAllRisks,
  onExportCleanFile,
  sourceFileName,
  onOpenAddModal,
  onDeleteNode,
}) => {
  const [panelTab, setPanelTab] = useState<'risks' | 'libraries'>('risks');
  const [targetNodeId, setTargetNodeId] = useState<string>('');
  const [swapProofs, setSwapProofs] = useState<Record<string, CounterfactualSwapProof>>({});
  const [swapErrors, setSwapErrors] = useState<Record<string, string>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [expandedFindingIds, setExpandedFindingIds] = useState<Record<string, boolean>>({});
  const [appTraceResult, setAppTraceResult] = useState<LibraryAppTraceResult | null>(null);
  const [showCustomPath, setShowCustomPath] = useState(false);

  useEffect(() => {
    setAppTraceResult(null);
    setShowCustomPath(false);
    if (!node) {
      setTargetNodeId('');
      return;
    }
    const other = allNodes.find((n) => n.internalId !== node.internalId);
    setTargetNodeId(other ? String(other.internalId) : '');
  }, [node?.internalId, allNodes.length]);

  // Selected Library Detail Inspector
  if (node) {
    const nodeMap = new Map(allNodes.map((n) => [n.internalId, n]));
    const outgoing = edges.filter((e) => e.sourceId === node.internalId);
    const incoming = edges.filter((e) => e.targetId === node.internalId);
    const otherNodes = allNodes.filter((n) => n.internalId !== node.internalId);
    const color = getLabelColor(node.primaryLabel);
    const categoryLabel = getFriendlyCategoryName(node.primaryLabel);
    const version = node.properties.version ? String(node.properties.version) : null;
    const license = node.properties.license ? String(node.properties.license) : null;
    const licenseExplanation = node.properties.licenseExplanation
      ? String(node.properties.licenseExplanation)
      : null;
    const depthVal =
      typeof node.properties.depth === 'number' && node.properties.depth < 99
        ? node.properties.depth
        : null;
    const isRoot = Boolean(node.properties.isRoot) || node.primaryLabel === 'YourApp';

    const handleFindPathSubmit = () => {
      const target = otherNodes.find((n) => String(n.internalId) === targetNodeId);
      if (target) {
        onFindPath(node, target);
      }
    };

    return (
      <aside
        aria-label={`Details for ${node.name}`}
        className="studio-surface h-full flex flex-col p-5 rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E1D4C2] dark:border-[#3D281D]">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#6E5A4C] dark:text-[#BEB5A9] flex flex-wrap items-center gap-1.5">
              <span style={{ color: color.stroke }} className="font-semibold">
                {categoryLabel}
              </span>
              {version && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Version {version}</span>
                </>
              )}
              {isStagedInTx && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">
                    In Safe Test
                  </span>
                </>
              )}
            </div>
            <h2 className="mt-1 font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2] leading-snug">
              {node.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to project summary"
            className="p-1.5 rounded-md text-[#6E5A4C] hover:text-[#291C0E] dark:hover:text-[#F4E6D2] hover:bg-[#E1D4C2]/60 dark:hover:bg-[#332116] transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Plain-English License & Layer Summary */}
        <div className="py-4 border-b border-[#E1D4C2] dark:border-[#3D281D] space-y-2.5 text-xs">
          {license && (
            <div className="space-y-1">
              <div className="font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
                License: {license}
              </div>
              {licenseExplanation && (
                <p className="text-[#4A3628] dark:text-[#BEB5A9] leading-relaxed">
                  {licenseExplanation}
                </p>
              )}
            </div>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
            <span>
              Used by <strong className="text-[#291C0E] dark:text-[#F4E6D2]">{incoming.length}</strong>{' '}
              {incoming.length === 1 ? 'part' : 'parts'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Relies on <strong className="text-[#291C0E] dark:text-[#F4E6D2]">{outgoing.length}</strong>{' '}
              {outgoing.length === 1 ? 'library' : 'libraries'}
            </span>
            {depthVal !== null && depthVal > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {depthVal === 1 ? 'Direct library' : `${depthVal} layers deep`}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Simple, Clear Library Actions */}
        <div className="py-4 border-b border-[#E1D4C2] dark:border-[#3D281D] space-y-2.5">
          {!isRoot && (
            <button
              type="button"
              onClick={() => setAppTraceResult(onTraceFromApp(node))}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 rounded-lg transition-opacity shadow-sm"
            >
              <Route className="w-3.5 h-3.5" aria-hidden="true" />
              Trace From My App
            </button>
          )}

          {appTraceResult && (
            <div className="rounded-lg border border-[#D8C9B8] dark:border-[#4A3224] bg-[#F4E6D2]/50 dark:bg-[#1A1008] p-3 space-y-1.5 text-xs">
              <p className="text-[#291C0E] dark:text-[#F4E6D2] leading-relaxed font-medium">
                {appTraceResult.summary}
              </p>
              {appTraceResult.paths.length > 0 && (
                <ol className="space-y-1 text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                  {appTraceResult.paths[0].map((stepName, i) => (
                    <li key={`${stepName}-${i}`}>
                      Step {i + 1}:{' '}
                      <span className="font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
                        {stepName}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onTraceNeighborhood(node, 3)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#291C0E] dark:text-[#F4E6D2] bg-[#F4E6D2]/70 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] rounded-lg transition-colors whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              Show Impact
            </button>

            {!isRoot ? (
              <button
                type="button"
                onClick={() => onTestRemoveLibrary(node)}
                disabled={inTransaction}
                title={
                  inTransaction
                    ? 'Keep or undo your current Safe Test first.'
                    : 'Preview removing this library with one-click undo.'
                }
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-950 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300/90 dark:border-amber-800/80 hover:bg-amber-100/80 dark:hover:bg-amber-950 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                Test Removal
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onTraceNeighborhood(node, 1)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#291C0E] dark:text-[#F4E6D2] bg-[#F4E6D2]/70 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] rounded-lg transition-colors whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                Direct Links
              </button>
            )}
          </div>

          {otherNodes.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowCustomPath((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]"
              >
                <GitBranch className="w-3 h-3" aria-hidden="true" />
                {showCustomPath ? 'Hide custom path finder' : 'Trace path to another library'}
                {showCustomPath ? (
                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                )}
              </button>

              {showCustomPath && (
                <div className="mt-2 flex items-center gap-1.5">
                  <select
                    id="path-target-select"
                    aria-label="Choose target library"
                    value={targetNodeId}
                    onChange={(e) => setTargetNodeId(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/55 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/45"
                  >
                    {otherNodes.map((n) => (
                      <option key={n.internalId} value={n.internalId}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleFindPathSubmit}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary rounded-lg whitespace-nowrap shrink-0"
                  >
                    Trace
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Connected Libraries */}
        <div className="py-4 flex-1 space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-[#4A3628] dark:text-[#E1D4C2] mb-2">
              Pulled in by ({incoming.length})
            </h3>
            {incoming.length === 0 ? (
              <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
                Nothing else points to this item.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {incoming.map((edge) => {
                  const source = nodeMap.get(edge.sourceId);
                  return (
                    <li key={edge.internalId}>
                      <button
                        type="button"
                        onClick={() => source && onSelectNode(source.internalId)}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs hover:bg-[#E1D4C2]/45 dark:hover:bg-[#332116] border border-[#E1D4C2] dark:border-[#4A3224] transition-colors flex items-center justify-between gap-2"
                      >
                        <span className="text-[#291C0E] dark:text-[#F4E6D2] truncate font-medium">
                          {source?.name ?? 'Connected item'}
                        </span>
                        <ArrowRight className="w-3 h-3 text-[#A78D78] shrink-0" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#4A3628] dark:text-[#E1D4C2] mb-2">
              Relies on ({outgoing.length})
            </h3>
            {outgoing.length === 0 ? (
              <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
                Does not rely on any deeper libraries.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {outgoing.map((edge) => {
                  const target = nodeMap.get(edge.targetId);
                  return (
                    <li key={edge.internalId}>
                      <button
                        type="button"
                        onClick={() => target && onSelectNode(target.internalId)}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs hover:bg-[#E1D4C2]/45 dark:hover:bg-[#332116] border border-[#E1D4C2] dark:border-[#4A3224] transition-colors flex items-center justify-between gap-2"
                      >
                        <span className="text-[#291C0E] dark:text-[#F4E6D2] truncate font-medium">
                          {target?.name ?? 'Connected library'}
                        </span>
                        <ArrowRight className="w-3 h-3 text-[#A78D78] shrink-0" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-[#E1D4C2] dark:border-[#3D281D] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenAddModal(node.internalId)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#291C0E] dark:text-[#F4E6D2] bg-[#F4E6D2]/70 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Connect Library
          </button>
          <button
            type="button"
            onClick={() => onDeleteNode(node)}
            aria-label={`Remove ${node.name}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Remove
          </button>
        </div>
      </aside>
    );
  }

  // Default Right Panel: Risk Findings Report + All Libraries Index
  const query = searchTerm.trim().toLowerCase();
  const filteredNodes = allNodes.filter((n) => {
    if (riskFilter === 'strict' && n.primaryLabel !== 'StrictLicense') return false;
    if (riskFilter === 'review' && n.primaryLabel !== 'ReviewLicense') return false;
    if (riskFilter === 'safe' && n.primaryLabel !== 'SafeLibrary' && n.primaryLabel !== 'YourApp')
      return false;
    if (!query) return true;
    return (
      n.name.toLowerCase().includes(query) ||
      getFriendlyCategoryName(n.primaryLabel).toLowerCase().includes(query) ||
      String(n.properties.license ?? '')
        .toLowerCase()
        .includes(query)
    );
  });

  return (
    <aside
      aria-label="Project risk findings and library list"
      className="studio-surface h-full flex flex-col p-5 rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] overflow-hidden"
    >
      {/* Clean Segmented Switch: Risk Findings vs All Libraries */}
      <div className="pb-3.5 border-b border-[#E1D4C2] dark:border-[#3D281D] shrink-0 space-y-3">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#E1D4C2]/65 dark:bg-[#160E07]">
          <button
            type="button"
            onClick={() => setPanelTab('risks')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              panelTab === 'risks'
                ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
            }`}
          >
            Risk Findings ({riskReport.findings.length})
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('libraries')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              panelTab === 'libraries'
                ? 'bg-[#FBF6EE] dark:bg-[#332116] text-[#291C0E] dark:text-[#F4E6D2] shadow-sm'
                : 'text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]'
            }`}
          >
            All Libraries ({allNodes.length})
          </button>
        </div>

        {panelTab === 'libraries' && (
          <div className="space-y-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#6E473B] dark:text-[#A78D78] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Search libraries or licenses"
                placeholder="Search library name or license…"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/60 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] placeholder:text-[#8F7D6E] dark:placeholder:text-[#8A7768] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/45 focus:border-[#6E473B]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'strict', label: 'Strict' },
                  { id: 'review', label: 'Review' },
                  { id: 'safe', label: 'Safe' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRiskFilter(item.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    riskFilter === item.id
                      ? 'bg-[#6E473B] text-[#F4E6D2] border-[#6E473B] dark:bg-[#E1D4C2] dark:text-[#291C0E] dark:border-[#E1D4C2]'
                      : 'bg-[#F4E6D2]/50 dark:bg-[#1A1008] text-[#6E5A4C] dark:text-[#BEB5A9] border-[#D8C9B8] dark:border-[#4A3224] hover:border-[#6E473B]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {panelTab === 'risks' ? (
        <div className="mt-3 flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
          {allNodes.length === 0 ? (
            <div className="py-10 px-3 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
                No project loaded
              </p>
              <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
                Drop a lockfile or click Load File.
              </p>
            </div>
          ) : riskReport.findings.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-3">
              <div className="mx-auto w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
                All clear · 0 risks
              </p>
              <button
                type="button"
                onClick={onExportCleanFile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity shadow-sm"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export Clean File
              </button>
            </div>
          ) : (
            <>
              <div className="pb-2.5 border-b border-[#EBE0D0] dark:border-[#382419] space-y-2.5">
                <div>
                  <div className="text-[11px] font-semibold text-[#7A5437] dark:text-[#D5B89E] mb-0.5">
                    Relate by Neo4j · Cypher 25 · Vector Swaps · ACID Undo
                  </div>
                  <div className="text-xs font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                    {riskReport.plainEnglishHeadline}
                  </div>
                </div>

                {riskReport.strictLicenseCount > 0 || riskReport.reviewLicenseCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onClearAllRisks}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity shadow-sm"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Clear Risks
                    </button>
                    <button
                      type="button"
                      onClick={onExportCleanFile}
                      title={
                        sourceFileName
                          ? `Export clean ${sourceFileName}`
                          : 'Export clean project file'
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Export Clean File
                    </button>
                  </div>
                ) : (
                  <div className="rounded-lg border border-emerald-300/80 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/35 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      0 license risks
                    </span>
                    <button
                      type="button"
                      onClick={onExportCleanFile}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      Export Clean File
                    </button>
                  </div>
                )}
              </div>

              {riskReport.findings.map((finding) => {
                const targetNode =
                  finding.targetNodeId != null
                    ? allNodes.find((n) => n.internalId === finding.targetNodeId) ?? null
                    : null;
                const cutNode =
                  finding.recommendedCutPoint != null
                    ? allNodes.find((n) => n.internalId === finding.recommendedCutPoint?.nodeId) ??
                      null
                    : null;
                const isHigh = finding.severity === 'high';
                const isMedium = finding.severity === 'medium';
                const isQueryExpanded = Boolean(expandedFindingIds[finding.id]);

                return (
                  <div
                    key={finding.id}
                    className="rounded-xl border border-[#D8C9B8] dark:border-[#4A3224] bg-[#F4E6D2]/45 dark:bg-[#1A1008]/90 p-3.5 space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectFinding(finding)}
                      className="w-full text-left space-y-1.5 group"
                    >
                      <div className="flex items-start gap-2">
                        {isHigh ? (
                          <ShieldAlert
                            className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : isMedium ? (
                          <AlertTriangle
                            className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : (
                          <Layers
                            className="w-4 h-4 text-[#6E473B] dark:text-[#E1D4C2] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-xs font-bold text-[#291C0E] dark:text-[#F4E6D2] group-hover:underline leading-snug">
                          {finding.title}
                        </span>
                      </div>

                      <p className="text-xs text-[#4A3628] dark:text-[#E1D4C2]/90 leading-relaxed">
                        {finding.plainEnglishSummary}
                      </p>

                      {finding.pathNames.length > 1 && (
                        <p className="text-[11px] text-[#6E473B] dark:text-[#BEB5A9] leading-snug">
                          Chain: {finding.pathNames.join(' → ')}
                        </p>
                      )}
                    </button>

                    {finding.recommendedCutPoint && (
                      <div className="rounded-lg bg-[#E1D4C2]/55 dark:bg-[#2A1B11] border border-[#D8C9B8] dark:border-[#4A3224] px-2.5 py-2 flex items-start gap-1.5 text-[11px] text-[#4A3628] dark:text-[#E1D4C2]">
                        <Scissors
                          className="w-3.5 h-3.5 text-[#6E473B] dark:text-[#E1D4C2] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span className="leading-snug">
                          {finding.recommendedCutPoint.plainEnglishTip}
                        </span>
                      </div>
                    )}

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!inTransaction && cutNode ? (
                          <button
                            type="button"
                            onClick={() => onTestRemoveLibrary(cutNode)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-amber-950 dark:text-amber-200 bg-amber-100/85 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-800 hover:bg-amber-200/80 transition-colors"
                          >
                            <FlaskConical className="w-3 h-3" aria-hidden="true" />
                            Test Cutting Here
                          </button>
                        ) : !inTransaction && targetNode && !Boolean(targetNode.properties.isRoot) ? (
                          <button
                            type="button"
                            onClick={() => onTestRemoveLibrary(targetNode)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-amber-950 dark:text-amber-200 bg-amber-100/85 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-800 hover:bg-amber-200/80 transition-colors"
                          >
                            <FlaskConical className="w-3 h-3" aria-hidden="true" />
                            Test Removing Safely
                          </button>
                        ) : null}

                        {!inTransaction && finding.category === 'license-trap' && (
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                const proof = onProveSafeSwap(finding);
                                setSwapProofs((prev) => ({ ...prev, [finding.id]: proof }));
                                setSwapErrors((prev) => {
                                  const next = { ...prev };
                                  delete next[finding.id];
                                  return next;
                                });
                              } catch (err: unknown) {
                                setSwapErrors((prev) => ({
                                  ...prev,
                                  [finding.id]:
                                    err instanceof Error ? err.message : 'Unable to prove swap.',
                                }));
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-emerald-950 dark:text-emerald-200 bg-emerald-100/85 dark:bg-emerald-950/60 border border-emerald-300/80 dark:border-emerald-800 hover:bg-emerald-200/80 transition-colors"
                          >
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            Prove Safe Swap
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedFindingIds((prev) => ({
                            ...prev,
                            [finding.id]: !prev[finding.id],
                          }))
                        }
                        className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]"
                      >
                        {isQueryExpanded ? (
                          <>
                            Hide check
                            <ChevronUp className="w-3 h-3" aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            How Relate found this
                            <ChevronDown className="w-3 h-3" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>

                    {swapErrors[finding.id] && (
                      <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-900 px-2.5 py-1.5 text-[11px] text-rose-800 dark:text-rose-200">
                        {swapErrors[finding.id]}
                      </div>
                    )}

                    {swapProofs[finding.id] && (
                      <div
                        data-testid="proven-swap-card"
                        className="rounded-lg border border-emerald-300/80 dark:border-emerald-800/80 bg-emerald-50/75 dark:bg-emerald-950/35 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            Relate Vector + ACID Swap Proof
                          </span>
                          <span className="text-[10px] font-mono text-emerald-800 dark:text-emerald-300">
                            {swapProofs[finding.id].rolledBackCleanly
                              ? `Rollback ${swapProofs[finding.id].nodesBefore}→${swapProofs[finding.id].nodesAfterRollback} · ${swapProofs[finding.id].elapsedMs} ms`
                              : 'Pending'}
                          </span>
                        </div>

                        {swapProofs[finding.id].chosenAlternative && (
                          <div className="text-[11px] text-[#291C0E] dark:text-[#F4E6D2] leading-snug">
                            Swap <strong>{swapProofs[finding.id].targetLibrary}</strong> →{' '}
                            <strong className="text-emerald-800 dark:text-emerald-300">
                              {swapProofs[finding.id].chosenAlternative?.name}{' '}
                              {swapProofs[finding.id].chosenAlternative?.version} (
                              {swapProofs[finding.id].chosenAlternative?.license})
                            </strong>{' '}
                            <span className="font-mono text-[10px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                              · {swapProofs[finding.id].chosenAlternative?.matchPercent}% cosine match
                            </span>
                          </div>
                        )}

                        <div className="text-[10.5px] text-emerald-900/90 dark:text-emerald-200/90">
                          Strict licenses: {swapProofs[finding.id].strictBefore} →{' '}
                          <strong>{swapProofs[finding.id].strictAfter}</strong> · Parents preserved:{' '}
                          <strong>{swapProofs[finding.id].parentsRewired}</strong> · Vector Index:{' '}
                          <strong>{swapProofs[finding.id].vectorIndexCreated ? 'Active' : 'Fallback'}</strong>
                        </div>

                        {swapProofs[finding.id].topAlternatives.length > 1 && (
                          <div className="text-[10px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                            Other vector matches:{' '}
                            {swapProofs[finding.id].topAlternatives
                              .slice(1)
                              .map((a) => `${a.name} (${a.license}, ${a.matchPercent}%)`)
                              .join(' · ')}
                          </div>
                        )}

                        {swapProofs[finding.id].chosenAlternative && (
                          <div className="pt-1">
                            <button
                              type="button"
                              data-testid="apply-safe-swap-export-btn"
                              onClick={() =>
                                onApplySafeSwapExport(finding, swapProofs[finding.id])
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity shadow-sm"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              Apply Safe Swap &amp; Export
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {isQueryExpanded && (
                      <div className="rounded-lg bg-[#291C0E] text-[#F4E6D2] p-2.5 font-mono text-[10.5px] overflow-x-auto leading-relaxed">
                        {swapProofs[finding.id]
                          ? `${finding.cypherUsed}\n\n-- Relate Vector + ACID Swap Query:\n${swapProofs[finding.id].cypherUsed}`
                          : finding.cypherUsed}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      ) : (
        <div className="mt-2 flex-1 min-h-0 divide-y divide-[#EBE0D0] dark:divide-[#382419] overflow-y-auto pr-1">
          {filteredNodes.length === 0 ? (
            <div className="py-10 px-3 text-center text-xs text-[#6E5A4C] dark:text-[#BEB5A9] leading-relaxed">
              {allNodes.length === 0
                ? 'No libraries added yet. Drop a project file or click Add Library to start.'
                : 'No matching libraries found.'}
            </div>
          ) : (
            filteredNodes.map((n) => {
              const color = getLabelColor(n.primaryLabel);
              const friendlyCat = getFriendlyCategoryName(n.primaryLabel);
              const lic = n.properties.license ? String(n.properties.license) : null;
              return (
                <button
                  key={n.internalId}
                  type="button"
                  onClick={() => onSelectNode(n.internalId)}
                  className="group w-full py-2.5 px-2 flex items-center justify-between gap-2 text-left hover:bg-[#E1D4C2]/45 dark:hover:bg-[#332116]/80 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#291C0E] dark:text-[#F4E6D2] truncate">
                      {n.name}
                    </div>
                    <div className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
                      <span style={{ color: color.stroke }} className="font-medium">
                        {friendlyCat}
                      </span>
                      {lic && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{lic}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <ArrowRight
                    className="w-3.5 h-3.5 text-[#BEB5A9] dark:text-[#6E5648] group-hover:text-[#6E473B] dark:group-hover:text-[#E1D4C2] group-hover:translate-x-0.5 transition-all shrink-0"
                    aria-hidden="true"
                  />
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
};
