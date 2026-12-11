import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  FlaskConical,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  REALISTIC_SAMPLE_LOCKFILE,
  buildRelateImportScript,
  getFriendlyCategoryName,
  parseProjectManifest,
} from './engine/dependencyParser';
import {
  SAMPLE_PRESETS,
  getSamplePresetLockfile,
  type SamplePresetId,
} from './engine/sampleGraphs';
import {
  computeTransactionDiff,
  exportGraphToCypher,
  getLabelColor,
} from './engine/graphModel';
import { guideSoundEngine } from './engine/guideAudio';
import {
  buildCleanedManifestExport,
  buildSwappedManifestExport,
  planRiskCleanup,
  type LoadedSourceManifest,
  type RemovedLibraryRef,
} from './engine/manifestCleaner';
import {
  evaluatePreInstallGate,
  simulateCutPointRemoval,
  type PreInstallGateRequest,
  type PreInstallGateResult,
} from './engine/agentGate';
import {
  formatReceiptMarkdownBlock,
  generateComplianceReceipt,
  type ComplianceAuditReceipt,
} from './engine/auditReceipt';
import {
  diffProjectManifests,
  type ReleaseDiffReport,
} from './engine/releaseDiff';
import {
  detectEcosystemFromFormat,
  proveCompliantSwap,
  type CounterfactualSwapProof,
} from './engine/swapProver';
import { relateEngine } from './engine/relateService';
import {
  AUDIT_QUERIES,
  answerLocalProjectQuestion,
  generatePlainEnglishAuditReport,
  runProjectRiskAudit,
  traceLibraryFromApp,
  type AuditFinding,
  type LibraryAppTraceResult,
  type ProjectRiskReport,
} from './engine/riskAudit';
import type {
  ActivePage,
  GraphNode,
  GraphSnapshot,
  RelateQueryResult,
  TransactionDiff,
} from './engine/types';
import { StartScreen } from './components/StartScreen';
import { TopBar } from './components/TopBar';
import { HomePage } from './components/HomePage';
import { GraphCanvas } from './components/GraphCanvas';
import { InspectorDrawer } from './components/InspectorDrawer';
import { NotesAskView } from './components/NotesAskView';
import { CypherLabView } from './components/CypherLabView';
import { AddEntityModal } from './components/AddEntityModal';
import { AnimatedGuideModal } from './components/AnimatedGuideModal';

const USER_GRAPH_STORAGE_KEY = 'meridian:user-project-graph:v3';
const LEGACY_GRAPH_KEY = 'meridian:user-graph:v2';
const LEGACY_GUIDE_KEY = 'meridian:guide-completed:v2';

const EMPTY_DIFF: TransactionDiff = {
  addedNodeIds: [],
  addedEdgeIds: [],
  removedNodeIds: [],
  removedEdgeIds: [],
};

const EMPTY_REPORT: ProjectRiskReport = {
  totalLibraries: 0,
  totalLinks: 0,
  strictLicenseCount: 0,
  reviewLicenseCount: 0,
  duplicateGroupCount: 0,
  circularLoopCount: 0,
  disconnectedCount: 0,
  topBlastRadiusName: null,
  topBlastRadiusCount: 0,
  findings: [],
  plainEnglishHeadline: 'No project loaded yet',
  plainEnglishVerdict:
    'Drop a project file from your computer or add libraries manually to check for hidden license traps, duplicate versions, and weak spots.',
};

function slugifyId(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'library'
  );
}

function getInitialGuideDurationMs(): number | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = new URLSearchParams(window.location.search).get('guideDuration');
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 60000) {
    return parsed;
  }
  return undefined;
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [hasStarted, setHasStarted] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return true;
    }
    return false;
  });

  const [activePage, setActivePage] = useState<ActivePage>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'studio';
    }
    return 'home';
  });

  const [guideOpen, setGuideOpen] = useState(false);
  const [hasCompletedGuide, setHasCompletedGuide] = useState(false);

  const [projectName, setProjectName] = useState<string | null>(null);
  const [sourceManifest, setSourceManifest] = useState<LoadedSourceManifest | null>(null);
  const [complianceReceipt, setComplianceReceipt] = useState<ComplianceAuditReceipt | null>(null);
  const [importNotices, setImportNotices] = useState<string[]>([]);
  const [graph, setGraph] = useState<GraphSnapshot>({ nodes: [], edges: [] });
  const [riskReport, setRiskReport] = useState<ProjectRiskReport>(EMPTY_REPORT);
  const [inTransaction, setInTransaction] = useState(false);
  const [txTargetLabel, setTxTargetLabel] = useState<string | null>(null);
  const [txBaseReport, setTxBaseReport] = useState<ProjectRiskReport | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<number[]>([]);
  const [highlightedEdgeIds, setHighlightedEdgeIds] = useState<number[]>([]);
  const [highlightNote, setHighlightNote] = useState<string | null>(null);
  const [hiddenLabels, setHiddenLabels] = useState<Set<string>>(new Set());

  const [txBaseSnapshot, setTxBaseSnapshot] = useState<GraphSnapshot | null>(null);
  const [transactionDiff, setTransactionDiff] = useState<TransactionDiff>(EMPTY_DIFF);

  const [cypherQuery, setCypherQuery] = useState<string>(AUDIT_QUERIES.strictLicenses);
  const [lastQueryResult, setLastQueryResult] = useState<RelateQueryResult | null>(null);
  const [lastPlanResult, setLastPlanResult] = useState<RelateQueryResult | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalConnectNodeId, setAddModalConnectNodeId] = useState<number | null>(null);

  const toolbarFileInputRef = useRef<HTMLInputElement | null>(null);
  const txBaseRef = useRef<GraphSnapshot | null>(null);
  txBaseRef.current = txBaseSnapshot;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const persistUserGraph = useCallback((snapshot: GraphSnapshot, name: string | null) => {
    try {
      if (snapshot.nodes.length === 0) {
        localStorage.removeItem(USER_GRAPH_STORAGE_KEY);
      } else {
        const script = exportGraphToCypher(snapshot, name || 'My Project');
        localStorage.setItem(USER_GRAPH_STORAGE_KEY, script);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const refreshGraphState = useCallback(
    (reSettle = false, shouldPersist = false, nextProjectName?: string | null) => {
      const snapshot = relateEngine.getFullGraph(reSettle);
      setGraph(snapshot);

      const report = runProjectRiskAudit(relateEngine);
      setRiskReport(report);

      const rootNode = snapshot.nodes.find((n) => n.primaryLabel === 'YourApp');
      const resolvedName =
        nextProjectName !== undefined ? nextProjectName : rootNode?.name ?? projectName;
      if (nextProjectName !== undefined || rootNode?.name) {
        setProjectName(resolvedName);
      }

      const telemetry = relateEngine.getTelemetry();
      setInTransaction(telemetry.inTransaction);
      if (txBaseRef.current && telemetry.inTransaction) {
        setTransactionDiff(computeTransactionDiff(txBaseRef.current, snapshot));
      } else {
        setTransactionDiff(EMPTY_DIFF);
      }
      if (shouldPersist && !telemetry.inTransaction) {
        persistUserGraph(snapshot, resolvedName);
      }
      return { snapshot, report };
    },
    [persistUserGraph, projectName]
  );

  // Initialize Relate WASM cleanly — starts empty or restores the user's own saved project map
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        try {
          localStorage.removeItem(LEGACY_GUIDE_KEY);
          localStorage.removeItem(LEGACY_GRAPH_KEY);
        } catch {
          // Ignore storage errors
        }

        await relateEngine.ensureInitialized();
        if (cancelled) return;

        let savedScript: string | null = null;
        try {
          savedScript = localStorage.getItem(USER_GRAPH_STORAGE_KEY);
        } catch {
          savedScript = null;
        }

        if (savedScript && savedScript.trim().length > 0) {
          const restored = relateEngine.restoreFromCypherScript(savedScript, 'project');
          if (restored && restored.nodes.length > 0) {
            setGraph(restored);
            const report = runProjectRiskAudit(relateEngine);
            setRiskReport(report);
            const rootNode = restored.nodes.find((n) => n.primaryLabel === 'YourApp');
            setProjectName(rootNode?.name ?? 'Saved Project');
          } else {
            setGraph(relateEngine.resetToEmpty());
            setRiskReport(EMPTY_REPORT);
          }
        } else {
          setGraph(relateEngine.resetToEmpty());
          setRiskReport(EMPTY_REPORT);
        }

        setEngineReady(true);
      } catch (err) {
        if (!cancelled) {
          setEngineError(
            err instanceof Error
              ? err.message
              : 'Could not start the local browser graph engine.'
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGuideComplete = useCallback(() => {
    setGuideOpen(false);
    setHasCompletedGuide(true);
  }, []);

  const handleImportProjectFile = useCallback(
    (rawText: string, fileName: string): { error: string | null } => {
      const parsed = parseProjectManifest(rawText, fileName);
      if (parsed.error || !parsed.graph) {
        return { error: parsed.error || 'Could not read that project file.' };
      }

      if (inTransaction) {
        relateEngine.rollbackTransaction();
        setTxBaseSnapshot(null);
        setTxBaseReport(null);
        setTxTargetLabel(null);
      }

      relateEngine.resetToEmpty();
      const script = buildRelateImportScript(parsed.graph);
      const importRes = relateEngine.importCypherScript(script);
      if (importRes.error) {
        return { error: `Could not build project map: ${importRes.error}` };
      }

      setSelectedNodeId(null);
      setHiddenLabels(new Set());
      setSourceManifest({
        fileName,
        rawText,
        format: parsed.graph.format,
        formatLabel: parsed.graph.formatLabel,
        initialNodes: parsed.graph.nodes,
      });
      setImportNotices(parsed.graph.warnings);
      const { report } = refreshGraphState(true, true, parsed.graph.projectName);

      // Immediately spotlight the highest-priority hidden risk chain if one exists
      const topRisk = report.findings[0];
      if (topRisk && topRisk.highlightedNodeIds.length > 0) {
        setHighlightedNodeIds(topRisk.highlightedNodeIds);
        setHighlightedEdgeIds(topRisk.highlightedEdgeIds);
        setHighlightNote(topRisk.title);
      } else {
        setHighlightedNodeIds([]);
        setHighlightedEdgeIds([]);
        setHighlightNote(null);
      }

      setActivePage('studio');
      return { error: null };
    },
    [inTransaction, refreshGraphState]
  );

  const pendingPresetRef = useRef<SamplePresetId | null>(null);

  const handleLoadSamplePreset = useCallback(
    (presetId: SamplePresetId) => {
      if (!engineReady) {
        pendingPresetRef.current = presetId;
        return;
      }
      const preset = getSamplePresetLockfile(presetId);
      handleImportProjectFile(preset.content, preset.fileName);
    },
    [engineReady, handleImportProjectFile]
  );

  useEffect(() => {
    if (engineReady && pendingPresetRef.current) {
      const next = pendingPresetRef.current;
      pendingPresetRef.current = null;
      const preset = getSamplePresetLockfile(next);
      handleImportProjectFile(preset.content, preset.fileName);
    }
  }, [engineReady, handleImportProjectFile]);

  const handleBeginTx = useCallback(() => {
    if (inTransaction) return;
    const base = relateEngine.getFullGraph(false);
    setTxBaseSnapshot(base);
    setTxBaseReport(riskReport);
    setTxTargetLabel('Custom safe test');
    relateEngine.beginTransaction();
    setInTransaction(true);
    setTransactionDiff(EMPTY_DIFF);
  }, [inTransaction, riskReport]);

  const handleCommitTx = useCallback(() => {
    if (!inTransaction) return;
    relateEngine.commitTransaction('Kept Safe Test changes');
    setTxBaseSnapshot(null);
    setTxBaseReport(null);
    setTxTargetLabel(null);
    setTransactionDiff(EMPTY_DIFF);
    setHighlightNote(null);
    refreshGraphState(false, true);
  }, [inTransaction, refreshGraphState]);

  const handleRollbackTx = useCallback(() => {
    if (!inTransaction) return;
    relateEngine.rollbackTransaction();
    setTxBaseSnapshot(null);
    setTxBaseReport(null);
    setTxTargetLabel(null);
    setTransactionDiff(EMPTY_DIFF);
    setHighlightedNodeIds([]);
    setHighlightedEdgeIds([]);
    setHighlightNote(null);
    refreshGraphState(false, false);
  }, [inTransaction, refreshGraphState]);

  const handleClearGraph = useCallback(() => {
    const empty = relateEngine.resetToEmpty();
    setGraph(empty);
    setRiskReport(EMPTY_REPORT);
    setProjectName(null);
    setSourceManifest(null);
    setImportNotices([]);
    setTxBaseSnapshot(null);
    setTxBaseReport(null);
    setTxTargetLabel(null);
    setTransactionDiff(EMPTY_DIFF);
    setInTransaction(false);
    setSelectedNodeId(null);
    setHighlightedNodeIds([]);
    setHighlightedEdgeIds([]);
    setHighlightNote(null);
    setHiddenLabels(new Set());
    setLastQueryResult(null);
    setLastPlanResult(null);
    persistUserGraph(empty, null);
  }, [persistUserGraph]);

  const handleAddLibrarySubmit = useCallback(
    (payload: {
      label: string;
      name: string;
      baseName: string;
      version: string;
      license: string;
      licenseRisk: 'safe' | 'review' | 'strict' | 'unknown';
      licenseExplanation: string;
      isRoot: boolean;
      connectFromNodeId?: number | null;
    }) => {
      const uid = `${payload.isRoot ? 'app' : 'lib'}:${slugifyId(payload.baseName)}@${slugifyId(payload.version)}-${Math.floor(Date.now() % 1000)}`;
      const secondaryLabel = payload.isRoot ? 'ProjectRoot' : 'Library';
      const props = {
        id: uid,
        name: payload.name,
        baseName: payload.baseName,
        version: payload.version,
        license: payload.license,
        licenseRisk: payload.licenseRisk,
        licenseExplanation: payload.licenseExplanation,
        isRoot: payload.isRoot,
        isDirect: !payload.isRoot,
        depth: payload.isRoot ? 0 : 1,
      };

      const ALLOWED_NODE_LABELS = new Set([
        'YourApp',
        'SafeLibrary',
        'ReviewLicense',
        'StrictLicense',
        'UnlistedLicense',
      ]);
      const safePrimaryLabel = ALLOWED_NODE_LABELS.has(payload.label)
        ? payload.label
        : 'SafeLibrary';
      const createRes = relateEngine.execute(
        `CREATE (n:${safePrimaryLabel}:${secondaryLabel} $props) RETURN n`,
        { props }
      );
      if (createRes.error) return;

      if (!payload.isRoot && payload.connectFromNodeId != null) {
        const parent = graph.nodes.find((n) => n.internalId === payload.connectFromNodeId);
        if (parent) {
          relateEngine.execute(
            `MATCH (a {id: $fromId}), (b {id: $toId}) CREATE (a)-[r:DEPENDS_ON]->(b) RETURN r`,
            { fromId: parent.uid, toId: uid }
          );
        }
      }

      const { snapshot } = refreshGraphState(
        false,
        true,
        payload.isRoot ? payload.name : undefined
      );
      const created = snapshot.nodes.find((n) => n.uid === uid);
      if (created) {
        setSelectedNodeId(created.internalId);
      }
      if (activePage === 'home') {
        setActivePage('studio');
      }
    },
    [graph.nodes, refreshGraphState, activePage]
  );

  const handleDeleteNode = useCallback(
    (node: GraphNode) => {
      relateEngine.execute('MATCH (n {id: $uid}) DETACH DELETE n', { uid: node.uid });
      setSelectedNodeId(null);
      setHighlightedNodeIds([]);
      setHighlightedEdgeIds([]);
      setHighlightNote(null);
      refreshGraphState(false, true);
    },
    [refreshGraphState]
  );

  const handleTraceNeighborhood = useCallback((node: GraphNode, hops: number) => {
    const safeHops = Math.max(1, Math.min(4, hops));
    const q = `MATCH p = (a {id: $uid})-[*1..${safeHops}]-(b) RETURN p LIMIT 40`;
    const res = relateEngine.execute(q, { uid: node.uid }, { readOnly: true });
    setHighlightedNodeIds(res.matchedNodeIds.length > 0 ? res.matchedNodeIds : [node.internalId]);
    setHighlightedEdgeIds(res.matchedEdgeIds);
    setHighlightNote(
      `Showing ${safeHops}-layer connections around ${node.name} (${res.matchedNodeIds.length || 1} items)`
    );
  }, []);

  const handleFindPath = useCallback((fromNode: GraphNode, toNode: GraphNode) => {
    const res = relateEngine.findConnectingPaths(fromNode.uid, toNode.uid, 5);
    if (res.matchedNodeIds.length > 0) {
      setHighlightedNodeIds(res.matchedNodeIds);
      setHighlightedEdgeIds(res.matchedEdgeIds);
      setHighlightNote(
        `Connection found between ${fromNode.name} and ${toNode.name} (${res.matchedNodeIds.length} steps)`
      );
    } else {
      setHighlightedNodeIds([fromNode.internalId, toNode.internalId]);
      setHighlightedEdgeIds([]);
      setHighlightNote(`No connection found between ${fromNode.name} and ${toNode.name}`);
    }
  }, []);

  const handleSelectFinding = useCallback((finding: AuditFinding) => {
    setHighlightedNodeIds(finding.highlightedNodeIds);
    setHighlightedEdgeIds(finding.highlightedEdgeIds);
    setHighlightNote(finding.title);
    if (finding.targetNodeId != null) {
      setSelectedNodeId(finding.targetNodeId);
    }
  }, []);

  const handleTestRemoveLibrary = useCallback(
    (node: GraphNode) => {
      if (inTransaction) return;
      const base = relateEngine.getFullGraph(false);
      setTxBaseSnapshot(base);
      setTxBaseReport(riskReport);
      setTxTargetLabel(node.name);
      relateEngine.beginTransaction();
      relateEngine.execute('MATCH (n {id: $uid}) DETACH DELETE n', { uid: node.uid });
      setSelectedNodeId(null);
      setHighlightedNodeIds([]);
      setHighlightedEdgeIds([]);
      setHighlightNote(
        `Safe Test: previewing removal of ${node.name}. Click Undo Safely to restore.`
      );
      refreshGraphState(false, false);
    },
    [inTransaction, riskReport, refreshGraphState]
  );

  const handleRunCypher = useCallback(
    (q: string) => {
      const res = relateEngine.execute(q);
      setLastQueryResult(res);
      const isMutation = /\b(CREATE|MERGE|SET|DELETE|REMOVE)\b/i.test(q);
      if (isMutation && !res.error) {
        refreshGraphState(false, true);
      }
      if (!res.error && res.matchedNodeIds.length > 0) {
        setHighlightedNodeIds(res.matchedNodeIds);
        setHighlightedEdgeIds(res.matchedEdgeIds);
        setHighlightNote(`Search matched ${res.matchedNodeIds.length} items on your map`);
      }
    },
    [refreshGraphState]
  );

  const handleClassifyCypher = useCallback((q: string) => {
    const plan = relateEngine.classify(q);
    setLastPlanResult(plan);
  }, []);

  const handleImportCypherScript = useCallback(
    (script: string) => {
      const res = relateEngine.importCypherScript(script);
      if (!res.error) {
        refreshGraphState(true, true);
      }
      return res;
    },
    [refreshGraphState]
  );

  const handleExportCypher = useCallback(() => {
    const script = exportGraphToCypher(graph, projectName || 'My Project');
    const blob = new Blob([script], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyId(projectName || 'meridian-project')}-map.cypher`;
    a.click();
    URL.revokeObjectURL(url);
  }, [graph, projectName]);

  const handleDownloadTestFile = useCallback(() => {
    const blob = new Blob([REALISTIC_SAMPLE_LOCKFILE], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sample-test-project-lock.json';
    link.click();
    URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (graph.nodes.length === 0) {
      setComplianceReceipt(null);
      return;
    }
    const rawBasis =
      sourceManifest?.rawText ?? exportGraphToCypher(graph, projectName || 'My Project');
    const formatLabel = sourceManifest?.formatLabel ?? 'Relate Project Graph';
    generateComplianceReceipt({
      projectName: projectName || 'My Project',
      formatLabel,
      rawManifestText: rawBasis,
      report: riskReport,
    })
      .then((receipt) => {
        if (!cancelled) setComplianceReceipt(receipt);
      })
      .catch(() => {
        if (!cancelled) setComplianceReceipt(null);
      });
    return () => {
      cancelled = true;
    };
  }, [graph, projectName, riskReport, sourceManifest]);

  const handleProveSafeSwap = useCallback(
    (finding: AuditFinding): CounterfactualSwapProof => {
      const targetName = finding.recommendedCutPoint?.name ?? finding.targetName;
      const ecosystem = detectEcosystemFromFormat(
        sourceManifest?.formatLabel ?? sourceManifest?.fileName ?? 'npm'
      );
      return proveCompliantSwap(
        {
          begin: () => relateEngine.beginTransaction(),
          rollback: () => relateEngine.rollbackTransaction(),
          isInTransaction: () => relateEngine.getTelemetry().inTransaction,
          execute: (q, params, opts) => relateEngine.execute(q, params, opts),
        },
        {
          targetLibrary: targetName,
          riskContextNames: [finding.targetName, ...finding.pathNames],
          ecosystem,
        }
      );
    },
    [sourceManifest]
  );

  const handleApplySafeSwapExport = useCallback(
    (finding: AuditFinding, proof: CounterfactualSwapProof) => {
      const chosen = proof.chosenAlternative;
      if (!chosen) return;

      const targetBase = (finding.recommendedCutPoint?.name ?? finding.targetName)
        .split(/\s+/)[0]
        .trim();

      let additionalRemovals: RemovedLibraryRef[] = [];
      if (!relateEngine.getTelemetry().inTransaction) {
        const cutSim = simulateCutPointRemoval(
          {
            begin: () => relateEngine.beginTransaction(),
            rollback: () => relateEngine.rollbackTransaction(),
            isInTransaction: () => relateEngine.getTelemetry().inTransaction,
            execute: (q, params, opts) => relateEngine.execute(q, params, opts),
          },
          targetBase
        );
        additionalRemovals = cutSim.disconnectedLibraries.map((name) => ({
          baseName: name.split(/\s+/)[0] || name,
          displayName: name,
        }));
      }

      const swapped = buildSwappedManifestExport({
        source: sourceManifest,
        targetBaseName: targetBase,
        replacement: {
          name: chosen.name,
          version: chosen.version,
          license: chosen.license,
        },
        additionalRemovals,
        survivingNodes: graph.nodes,
        fallbackProjectName: projectName,
      });

      const blob = new Blob([swapped.content], { type: swapped.mimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = swapped.fileName;
      link.click();
      URL.revokeObjectURL(url);

      setImportNotices([
        `Exported "${swapped.fileName}": replaced ${swapped.swappedFrom} with ${swapped.swappedTo} (${swapped.replacementLicense}). Drop it back into Meridian anytime to verify 0 strict traps.`,
      ]);
    },
    [graph.nodes, projectName, sourceManifest]
  );

  const handleRunReleaseDiff = useCallback(
    async (
      beforeRaw: string,
      beforeFileName: string,
      afterRaw: string,
      afterFileName: string
    ): Promise<ReleaseDiffReport> =>
      diffProjectManifests({
        beforeRaw,
        beforeFileName,
        afterRaw,
        afterFileName,
        maxPackages: 250,
        auditGraph: (parsedGraph) =>
          relateEngine.runOnIsolatedGraph(buildRelateImportScript(parsedGraph), (isoExec) =>
            runProjectRiskAudit(isoExec)
          ),
      }),
    []
  );

  const handleDownloadAuditReport = useCallback(() => {
    const baseMarkdown = generatePlainEnglishAuditReport(projectName || 'My Project', riskReport);
    const markdown = complianceReceipt
      ? `${baseMarkdown}\n${formatReceiptMarkdownBlock(complianceReceipt)}`
      : baseMarkdown;
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyId(projectName || 'meridian-project')}-audit-report.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [projectName, riskReport, complianceReceipt]);

  const handleClearAllRisks = useCallback(() => {
    const cleanup = planRiskCleanup(relateEngine, graph.nodes);
    if (cleanup.nodeIdsToRemove.length === 0) return;

    if (!inTransaction) {
      const base = relateEngine.getFullGraph(false);
      setTxBaseSnapshot(base);
      setTxBaseReport(riskReport);
      relateEngine.beginTransaction();
      setInTransaction(true);
    }

    setTxTargetLabel(
      `all license risks (${cleanup.nodeIdsToRemove.length} ${
        cleanup.nodeIdsToRemove.length === 1 ? 'library' : 'libraries'
      })`
    );

    for (const nodeId of cleanup.nodeIdsToRemove) {
      relateEngine.execute('MATCH (n) WHERE id(n) = $id DETACH DELETE n', { id: nodeId });
    }

    setSelectedNodeId(null);
    setHighlightedNodeIds([]);
    setHighlightedEdgeIds([]);
    setHighlightNote(
      `Cleared ${cleanup.strictCleared + cleanup.reviewCleared} license ${
        cleanup.strictCleared + cleanup.reviewCleared === 1 ? 'risk' : 'risks'
      } (${cleanup.removedDisplayNames.join(', ')}). Export your clean file or click Keep Change / Undo Safely.`
    );
    refreshGraphState(false, false);
  }, [graph.nodes, inTransaction, riskReport, refreshGraphState]);

  const handleExportCleanFile = useCallback(() => {
    if (graph.nodes.length === 0) return;

    // If license risks are still present on the live map, compute their exact removal plan
    // so the exported file is immediately clean without requiring an extra click.
    const cleanup = planRiskCleanup(relateEngine, graph.nodes);
    const removeIdSet = new Set(cleanup.nodeIdsToRemove);
    const survivingForExport =
      removeIdSet.size > 0
        ? graph.nodes.filter((n) => !removeIdSet.has(n.internalId))
        : graph.nodes;

    const explicitRemovals: RemovedLibraryRef[] =
      removeIdSet.size > 0
        ? graph.nodes
            .filter((n) => removeIdSet.has(n.internalId))
            .map((n) => ({
              baseName: String(n.properties.baseName ?? n.name.split(' ')[0] ?? n.name),
              version: n.properties.version ? String(n.properties.version) : undefined,
              displayName: n.name,
            }))
        : [];

    const exported = buildCleanedManifestExport(
      sourceManifest,
      survivingForExport,
      explicitRemovals,
      projectName
    );

    const blob = new Blob([exported.content], { type: exported.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exported.fileName;
    link.click();
    URL.revokeObjectURL(url);

    setImportNotices([
      exported.removedCount > 0
        ? `Exported "${exported.fileName}" with ${exported.removedCount} risky/removed ${
            exported.removedCount === 1 ? 'library' : 'libraries'
          } stripped out and ${exported.keptCount} safe ${
            exported.keptCount === 1 ? 'library' : 'libraries'
          } preserved. Drop it back in anytime to verify 0 license risks.`
        : `Exported "${exported.fileName}" (${exported.keptCount} safe libraries preserved).`,
    ]);
  }, [graph.nodes, sourceManifest, projectName]);

  const handleLoadRealisticSample = useCallback(() => {
    const res = handleImportProjectFile(
      REALISTIC_SAMPLE_LOCKFILE,
      'northstar-storefront-package-lock.json'
    );
    if (!res.error) {
      setImportNotices([]);
    }
  }, [handleImportProjectFile]);

  const handleTraceFromApp = useCallback((node: GraphNode): LibraryAppTraceResult => {
    const res = traceLibraryFromApp(relateEngine, node.internalId, node.name);
    setHighlightedNodeIds(res.matchedNodeIds);
    setHighlightedEdgeIds(res.matchedEdgeIds);
    setHighlightNote(res.summary);
    return res;
  }, []);

  const handleAskGraphQuestion = useCallback(
    async (question: string) => {
      // 1. Try 100% private, instant browser-local Relate answer first
      const local = answerLocalProjectQuestion(question, riskReport, relateEngine);
      if (local.handledLocally) {
        if (local.matchedNodeIds.length > 0) {
          setHighlightedNodeIds(local.matchedNodeIds);
          setHighlightedEdgeIds(local.matchedEdgeIds);
          setHighlightNote(`Highlighted ${local.matchedNodeIds.length} items from your question`);
        }
        return {
          cypher: local.cypher,
          answer: local.answer,
          result: null,
          matchedCount: local.matchedNodeIds.length,
        };
      }

      return {
        cypher: '',
        answer:
          'Your project stays 100% private in this browser. Try asking about strict licenses, duplicate versions, your biggest weak spot, circular loops, or mention any specific library name from your map.',
        result: null,
        matchedCount: 0,
      };
    },
    [riskReport]
  );

  const selectedNode =
    selectedNodeId != null
      ? graph.nodes.find((n) => n.internalId === selectedNodeId) ?? null
      : null;

  const uniqueLabels = Array.from(new Set(graph.nodes.map((n) => n.primaryLabel))).sort();
  const libraryCount = graph.nodes.filter((n) => n.primaryLabel !== 'YourApp').length || graph.nodes.length;

  const toggleLabelVisibility = (label: string) => {
    setHiddenLabels((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  // Plain-English Before vs After Safe Test comparison summary
  const buildSafeTestComparisonSentence = (): string => {
    if (!txBaseReport) {
      return 'Safe Test mode is active. Preview any edits below, then choose Keep Change or Undo Safely.';
    }
    const parts: string[] = [];
    if (txBaseReport.strictLicenseCount !== riskReport.strictLicenseCount) {
      parts.push(
        `strict licenses changed from ${txBaseReport.strictLicenseCount} to ${riskReport.strictLicenseCount}`
      );
    }
    if (txBaseReport.duplicateGroupCount !== riskReport.duplicateGroupCount) {
      parts.push(
        `duplicate version conflicts changed from ${txBaseReport.duplicateGroupCount} to ${riskReport.duplicateGroupCount}`
      );
    }
    const newlyDisconnected = Math.max(
      0,
      riskReport.disconnectedCount - txBaseReport.disconnectedCount
    );
    if (newlyDisconnected > 0) {
      parts.push(
        `${newlyDisconnected} deeper ${newlyDisconnected === 1 ? 'library became' : 'libraries became'} disconnected`
      );
    }
    if (parts.length === 0) {
      return `Previewing changes${txTargetLabel ? ` (${txTargetLabel})` : ''}. No other libraries were broken — click Keep Change to save or Undo Safely to restore.`;
    }
    return `Previewing removal of ${txTargetLabel || 'selected item'}: ${parts.join(', ')}.`;
  };

  if (!hasStarted) {
    return (
      <>
        <StartScreen
          darkMode={darkMode}
          onStart={() => {
            setHasStarted(true);
            setActivePage('home');
          }}
          onStartWithGuide={() => {
            guideSoundEngine.unlock();
            setHasStarted(true);
            setActivePage('home');
            setGuideOpen(true);
          }}
          onStartWithPreset={(presetId) => {
            setHasStarted(true);
            setActivePage('studio');
            handleLoadSamplePreset(presetId);
          }}
          onDownloadTestFile={handleDownloadTestFile}
          onToggleTheme={() => setDarkMode((d) => !d)}
        />
        <AnimatedGuideModal
          open={guideOpen}
          durationMs={getInitialGuideDurationMs()}
          onClose={() => setGuideOpen(false)}
          onComplete={handleGuideComplete}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col meridian-canvas-bg text-[#291C0E] dark:text-[#F4E6D2] transition-colors">
      <TopBar
        activePage={activePage}
        libraryCount={libraryCount}
        inTransaction={inTransaction}
        darkMode={darkMode}
        hasCompletedGuide={hasCompletedGuide}
        onNavigate={setActivePage}
        onOpenGuide={() => {
          guideSoundEngine.unlock();
          setGuideOpen(true);
        }}
        onOpenAddLibrary={() => {
          setAddModalConnectNodeId(selectedNodeId);
          setAddModalOpen(true);
        }}
        onToggleTheme={() => setDarkMode((d) => !d)}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 pt-5">
        {engineError ? (
          <div className="max-w-lg mx-auto my-16 p-6 rounded-2xl border border-rose-300 dark:border-rose-800 bg-[#FBF6EE] dark:bg-[#24170E] text-center space-y-2">
            <h1 className="font-display text-lg font-bold text-rose-800 dark:text-rose-300">
              Local Engine Unavailable
            </h1>
            <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">{engineError}</p>
          </div>
        ) : !engineReady ? (
          <div className="py-24 text-center text-sm text-[#6E5A4C] dark:text-[#BEB5A9]">
            Starting private local project engine…
          </div>
        ) : (
          <>
            {activePage === 'home' && (
              <HomePage
                libraryCount={libraryCount}
                edgeCount={graph.edges.length}
                strictRiskCount={riskReport.strictLicenseCount}
                projectName={projectName}
                hasCompletedGuide={hasCompletedGuide}
                onNavigate={setActivePage}
                onOpenGuide={() => {
                  guideSoundEngine.unlock();
                  setGuideOpen(true);
                }}
                onImportProjectFile={handleImportProjectFile}
                onLoadRealisticSample={handleLoadRealisticSample}
                onLoadSamplePreset={handleLoadSamplePreset}
                onDownloadTestFile={handleDownloadTestFile}
              />
            )}

            {activePage === 'studio' && (
              <div className="space-y-3.5 pb-8">
                {/* Live Safe Test Before-vs-After Banner */}
                {inTransaction && (
                  <div
                    role="status"
                    data-testid="safe-test-banner"
                    className="rounded-xl border border-amber-400/80 dark:border-amber-700 bg-amber-50/95 dark:bg-amber-950/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm"
                  >
                    <div className="flex items-start gap-2.5">
                      <FlaskConical
                        className="w-4 h-4 text-amber-800 dark:text-amber-300 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <div className="font-semibold text-amber-950 dark:text-amber-100 leading-relaxed">
                          {buildSafeTestComparisonSentence()}
                        </div>
                        <div className="text-[11px] text-amber-900/85 dark:text-amber-200/85">
                          Running inside a reversible Relate preview — nothing is saved until you
                          click Keep Change.
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleExportCleanFile}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity whitespace-nowrap shadow-sm"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        Export Clean File
                      </button>
                      <button
                        type="button"
                        onClick={handleCommitTx}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 transition-colors whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Keep Change
                      </button>
                      <button
                        type="button"
                        onClick={handleRollbackTx}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-950 bg-amber-300 hover:bg-amber-400 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Undo Safely
                      </button>
                    </div>
                  </div>
                )}

                {importNotices.length > 0 && !inTransaction && (
                  <div className="rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[#4A3628] dark:text-[#E1D4C2]">
                    <span>{importNotices[0]}</span>
                    <button
                      type="button"
                      onClick={() => setImportNotices([])}
                      className="font-semibold text-[#6E473B] dark:text-[#F4E6D2] hover:underline shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Clean Plain-English Project Map Toolbar */}
                <div className="studio-surface rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      data-testid="studio-graph-stats"
                      className="text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] tabular-nums pr-2.5 border-r border-[#E1D4C2] dark:border-[#3D281D]"
                    >
                      {libraryCount} {libraryCount === 1 ? 'library' : 'libraries'} ·{' '}
                      {graph.edges.length} {graph.edges.length === 1 ? 'link' : 'links'}
                      {riskReport.strictLicenseCount > 0 && (
                        <span className="text-rose-700 dark:text-rose-400">
                          {' '}
                          · {riskReport.strictLicenseCount} strict license
                          {riskReport.strictLicenseCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </span>

                    {uniqueLabels.map((lbl) => {
                      const hidden = hiddenLabels.has(lbl);
                      const color = getLabelColor(lbl);
                      return (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => toggleLabelVisibility(lbl)}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                            hidden
                              ? 'opacity-45 border-[#CBBBA8] dark:border-[#4A3224] text-[#6E5A4C]'
                              : 'border-[#CBBBA8] dark:border-[#4A3224] bg-[#F4E6D2]/60 dark:bg-[#1A1008] text-[#291C0E] dark:text-[#F4E6D2]'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: color.stroke }}
                          />
                          {getFriendlyCategoryName(lbl)}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={toolbarFileInputRef}
                      type="file"
                      accept=".json,.txt,.lock,.yaml,.yml"
                      aria-label="Import a project file from your computer"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const text = await file.text();
                          const res = handleImportProjectFile(text, file.name);
                          if (res.error) setImportNotices([res.error]);
                        }
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => toolbarFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 shadow-sm whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      Load File
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAddModalConnectNodeId(selectedNodeId);
                        setAddModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Add
                    </button>

                    {!inTransaction && graph.nodes.length > 0 && (
                      <button
                        type="button"
                        onClick={handleBeginTx}
                        title="Try edits inside a safe preview and undo with one click."
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
                      >
                        <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                        Safe Test
                      </button>
                    )}

                    {graph.nodes.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearGraph}
                        aria-label="Clear project map"
                        title="Clear workspace"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Main Map Canvas + Risk Findings / Library Details Panel */}
                <div
                  className={`grid grid-cols-1 lg:grid-cols-12 gap-4 ${
                    inTransaction
                      ? 'h-[calc(100vh-276px)] min-h-[450px]'
                      : 'h-[calc(100vh-195px)] min-h-[520px]'
                  }`}
                >
                  <div className="lg:col-span-8 xl:col-span-8 h-full min-h-[460px]">
                    <GraphCanvas
                      nodes={graph.nodes}
                      edges={graph.edges}
                      selectedNodeId={selectedNodeId}
                      highlightedNodeIds={highlightedNodeIds}
                      highlightedEdgeIds={highlightedEdgeIds}
                      hiddenLabels={hiddenLabels}
                      transactionDiff={transactionDiff}
                      inTransaction={inTransaction}
                      darkMode={darkMode}
                      highlightNote={highlightNote}
                      onSelectNode={setSelectedNodeId}
                      onPositionsUpdated={(updated) => relateEngine.syncNodePositions(updated)}
                      onClearHighlight={() => {
                        setHighlightedNodeIds([]);
                        setHighlightedEdgeIds([]);
                        setHighlightNote(null);
                      }}
                      onAddFirstNode={() => {
                        setAddModalConnectNodeId(null);
                        setAddModalOpen(true);
                      }}
                      onImportProjectFile={handleImportProjectFile}
                      onLoadRealisticSample={handleLoadRealisticSample}
                      onPlayGuide={() => {
                        guideSoundEngine.unlock();
                        setGuideOpen(true);
                      }}
                      hasCompletedGuide={hasCompletedGuide}
                    />
                  </div>

                  <div className="lg:col-span-4 xl:col-span-4 h-full min-h-[340px]">
                    <InspectorDrawer
                      node={selectedNode}
                      allNodes={graph.nodes}
                      edges={graph.edges}
                      riskReport={riskReport}
                      isStagedInTx={
                        selectedNode
                          ? transactionDiff.addedNodeIds.includes(selectedNode.internalId)
                          : false
                      }
                      inTransaction={inTransaction}
                      onClose={() => setSelectedNodeId(null)}
                      onSelectNode={setSelectedNodeId}
                      onSelectFinding={handleSelectFinding}
                      onTraceNeighborhood={handleTraceNeighborhood}
                      onTraceFromApp={handleTraceFromApp}
                      onFindPath={handleFindPath}
                      onTestRemoveLibrary={handleTestRemoveLibrary}
                      onProveSafeSwap={handleProveSafeSwap}
                      onApplySafeSwapExport={handleApplySafeSwapExport}
                      onClearAllRisks={handleClearAllRisks}
                      onExportCleanFile={handleExportCleanFile}
                      sourceFileName={sourceManifest?.fileName ?? null}
                      onOpenAddModal={(connectId) => {
                        setAddModalConnectNodeId(connectId ?? null);
                        setAddModalOpen(true);
                      }}
                      onDeleteNode={handleDeleteNode}
                    />
                  </div>
                </div>

                {/* Scrollable Below-Canvas Functional Strip: License Distribution, Top Hubs & Scale Presets */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
                  <section
                    aria-label="License distribution and scale presets"
                    className="lg:col-span-6 studio-surface rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-4 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                        License Distribution
                      </h2>
                      <span className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
                        {graph.nodes.length} nodes · {graph.edges.length} edges
                      </span>
                    </div>

                    {(() => {
                      const safeCount = graph.nodes.filter(
                        (n) => n.primaryLabel === 'SafeLibrary' || n.primaryLabel === 'YourApp'
                      ).length;
                      const reviewCount = graph.nodes.filter(
                        (n) => n.primaryLabel === 'ReviewLicense'
                      ).length;
                      const strictCount = graph.nodes.filter(
                        (n) => n.primaryLabel === 'StrictLicense'
                      ).length;
                      const unlistedCount = graph.nodes.filter(
                        (n) => n.primaryLabel === 'UnlistedLicense'
                      ).length;
                      const total = Math.max(1, graph.nodes.length);

                      return (
                        <div className="space-y-3">
                          <div className="h-2.5 w-full rounded-full bg-[#E1D4C2] dark:bg-[#160E07] overflow-hidden flex">
                            <div
                              style={{ width: `${(safeCount / total) * 100}%` }}
                              className="bg-emerald-600/85 dark:bg-emerald-500/80 h-full"
                            />
                            <div
                              style={{ width: `${(reviewCount / total) * 100}%` }}
                              className="bg-amber-500/85 h-full"
                            />
                            <div
                              style={{ width: `${(strictCount / total) * 100}%` }}
                              className="bg-rose-600/90 h-full"
                            />
                            <div
                              style={{ width: `${(unlistedCount / total) * 100}%` }}
                              className="bg-[#8F7D6E] h-full"
                            />
                          </div>

                          <div className="grid grid-cols-4 gap-2 text-xs tabular-nums">
                            <div>
                              <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">Safe</div>
                              <div className="font-bold text-emerald-700 dark:text-emerald-400">
                                {safeCount}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">Review</div>
                              <div className="font-bold text-amber-700 dark:text-amber-400">
                                {reviewCount}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">Strict</div>
                              <div className="font-bold text-rose-700 dark:text-rose-400">
                                {strictCount}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">Unlisted</div>
                              <div className="font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                                {unlistedCount}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="pt-3 border-t border-[#E1D4C2] dark:border-[#3D281D] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#6E5A4C] dark:text-[#BEB5A9]">
                        Switch live scale:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {SAMPLE_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleLoadSamplePreset(preset.id)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
                          >
                            {preset.nodesLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>

                  <section
                    aria-label="Highest impact libraries"
                    className="lg:col-span-6 studio-surface rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                        Top Dependency Hubs
                      </h2>
                      <span className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                        Click to inspect on map
                      </span>
                    </div>

                    {(() => {
                      const inDegree = new Map<number, number>();
                      for (const e of graph.edges) {
                        inDegree.set(e.targetId, (inDegree.get(e.targetId) ?? 0) + 1);
                      }
                      const topHubs = graph.nodes
                        .filter((n) => n.primaryLabel !== 'YourApp')
                        .map((n) => ({ node: n, inbound: inDegree.get(n.internalId) ?? 0 }))
                        .sort((a, b) => b.inbound - a.inbound)
                        .slice(0, 5);

                      if (topHubs.length === 0) {
                        return (
                          <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9] py-4 text-center">
                            Load a project to rank shared dependency hubs.
                          </p>
                        );
                      }

                      return (
                        <ul className="divide-y divide-[#EBE0D0] dark:divide-[#382419]">
                          {topHubs.map(({ node: hubNode, inbound }) => (
                            <li key={hubNode.internalId}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedNodeId(hubNode.internalId);
                                  handleTraceNeighborhood(hubNode, 2);
                                }}
                                className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-[#F4E6D2]/50 dark:hover:bg-[#332116]/60 px-1.5 rounded-md transition-colors text-xs"
                              >
                                <span className="font-semibold text-[#291C0E] dark:text-[#F4E6D2] truncate">
                                  {hubNode.name}
                                </span>
                                <span className="text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums whitespace-nowrap shrink-0">
                                  {String(hubNode.properties.license ?? 'Unlisted')} · {inbound}{' '}
                                  {inbound === 1 ? 'link' : 'links'}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </section>
                </div>
              </div>
            )}

            {activePage === 'ask' && (
              <NotesAskView
                libraryCount={libraryCount}
                edgeCount={graph.edges.length}
                inTransaction={inTransaction}
                riskReport={riskReport}
                complianceReceipt={complianceReceipt}
                sourceFileName={sourceManifest?.fileName ?? null}
                onImportProjectFile={handleImportProjectFile}
                onLoadRealisticSample={handleLoadRealisticSample}
                onDownloadAuditReport={handleDownloadAuditReport}
                onExportCleanFile={handleExportCleanFile}
                onAskGraphQuestion={handleAskGraphQuestion}
                onOpenStudio={() => setActivePage('studio')}
                onOpenAddLibrary={() => {
                  setAddModalConnectNodeId(null);
                  setAddModalOpen(true);
                }}
              />
            )}

            {activePage === 'cypher' && (
              <CypherLabView
                query={cypherQuery}
                lastResult={lastQueryResult}
                lastPlan={lastPlanResult}
                nodeCount={graph.nodes.length}
                edgeCount={graph.edges.length}
                inTransaction={inTransaction}
                onChangeQuery={setCypherQuery}
                onRunQuery={handleRunCypher}
                onClassifyQuery={handleClassifyCypher}
                onImportScript={handleImportCypherScript}
                onImportProjectFile={handleImportProjectFile}
                onExportScript={handleExportCypher}
                onRunPreInstallGate={(req: PreInstallGateRequest): PreInstallGateResult =>
                  evaluatePreInstallGate(
                    {
                      begin: () => relateEngine.beginTransaction(),
                      rollback: () => relateEngine.rollbackTransaction(),
                      isInTransaction: () => relateEngine.getTelemetry().inTransaction,
                      execute: (q, params, opts) => relateEngine.execute(q, params, opts),
                    },
                    req
                  )
                }
                onRunReleaseDiff={handleRunReleaseDiff}
                onViewInStudio={() => setActivePage('studio')}
              />
            )}
          </>
        )}
      </main>

      <AddEntityModal
        open={addModalOpen}
        existingNodes={graph.nodes}
        preselectedConnectNodeId={addModalConnectNodeId}
        inTransaction={inTransaction}
        onClose={() => setAddModalOpen(false)}
        onSubmit={handleAddLibrarySubmit}
      />

      <AnimatedGuideModal
        open={guideOpen}
        durationMs={getInitialGuideDurationMs()}
        onClose={() => setGuideOpen(false)}
        onComplete={handleGuideComplete}
      />
    </div>
  );
}
