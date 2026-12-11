import { parseProjectManifest, type ParsedProjectGraph } from './dependencyParser';
import { runProjectRiskAudit, type AuditExecutor, type ProjectRiskReport } from './riskAudit';

export interface ReleaseDiffTrapItem {
  targetName: string;
  title: string;
  severity: 'high' | 'medium';
  pathNames: string[];
  culpritDirectPackage: string | null;
  recommendedCutPoint: string | null;
}

export interface ReleaseDiffSummaryCounts {
  projectName: string;
  formatLabel: string;
  totalLibraries: number;
  strictLicenseCount: number;
  reviewLicenseCount: number;
  duplicateGroupCount: number;
  circularLoopCount: number;
}

export interface ReleaseDiffReport {
  verdict: 'REGRESSION' | 'IMPROVED' | 'CLEAN_CHANGE';
  before: ReleaseDiffSummaryCounts;
  after: ReleaseDiffSummaryCounts;
  addedLibraries: string[];
  removedLibraries: string[];
  newStrictTraps: ReleaseDiffTrapItem[];
  resolvedStrictTraps: ReleaseDiffTrapItem[];
  newReviewRisks: ReleaseDiffTrapItem[];
  resolvedReviewRisks: ReleaseDiffTrapItem[];
  newCircularLoops: string[];
  resolvedCircularLoops: string[];
  newDuplicates: string[];
  culpritDirectPackages: string[];
  plainEnglishHeadline: string;
  plainEnglishVerdict: string;
  cypherUsed: string;
  elapsedMs: number;
}

export const RELEASE_DIFF_CYPHER = `
// Executed in isolated Relate graphs for Baseline (v1) vs Candidate (v2)
MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(risky)
WHERE risky.licenseRisk IN ['strict', 'review']
RETURN risky.name AS library, risky.license AS license, risky.licenseRisk AS risk,
       [n IN nodes(p) | n.name] AS chain, length(p) AS depth
ORDER BY depth ASC
`.trim();

/**
 * Built-in 1-click preset: Clean v1.0 release vs. Agent PR v1.1 that introduces
 * a hidden 4-hop GPL-3.0 invoice PDF renderer and a 3-library circular loop.
 */
export const RELEASE_DIFF_SAMPLE_BEFORE = JSON.stringify(
  {
    name: 'northstar-storefront',
    version: '1.0.0',
    lockfileVersion: 3,
    packages: {
      '': {
        name: 'northstar-storefront',
        version: '1.0.0',
        license: 'MIT',
        dependencies: {
          'checkout-kit': '^3.1.0',
          'analytics-sdk': '^1.8.0',
          'cart-rules': '^1.9.0',
          lodash: '^4.17.21',
        },
      },
      'node_modules/checkout-kit': {
        version: '3.1.0',
        license: 'MIT',
        dependencies: {
          'shared-crypto': '^4.0.2',
          lodash: '^4.17.21',
        },
      },
      'node_modules/analytics-sdk': {
        version: '1.8.3',
        license: 'ISC',
        dependencies: {
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/cart-rules': {
        version: '1.9.0',
        license: 'MIT',
        dependencies: {
          'promo-engine': '^1.1.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/promo-engine': {
        version: '1.1.0',
        license: 'MIT',
      },
      'node_modules/shared-crypto': {
        version: '4.0.2',
        license: 'MIT',
      },
      'node_modules/lodash': {
        version: '4.17.21',
        license: 'MIT',
      },
    },
  },
  null,
  2
);

export const RELEASE_DIFF_SAMPLE_AFTER = JSON.stringify(
  {
    name: 'northstar-storefront',
    version: '1.1.0',
    lockfileVersion: 3,
    packages: {
      '': {
        name: 'northstar-storefront',
        version: '1.1.0',
        license: 'MIT',
        dependencies: {
          'checkout-kit': '^3.2.0',
          'analytics-sdk': '^1.8.0',
          'cart-rules': '^2.0.0',
          'media-preview': '^1.4.0',
          lodash: '^4.17.21',
        },
      },
      'node_modules/checkout-kit': {
        version: '3.2.1',
        license: 'MIT',
        dependencies: {
          'invoice-builder': '^2.1.0',
          'shared-crypto': '^4.0.2',
          lodash: '^4.17.21',
        },
      },
      'node_modules/invoice-builder': {
        version: '2.1.4',
        license: 'Apache-2.0',
        dependencies: {
          'document-layout': '^1.3.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/document-layout': {
        version: '1.3.2',
        license: 'MIT',
        dependencies: {
          'legacy-pdf-core': '^0.9.4',
        },
      },
      'node_modules/legacy-pdf-core': {
        version: '0.9.4',
        license: 'GPL-3.0-only',
      },
      'node_modules/media-preview': {
        version: '1.4.0',
        license: 'MIT',
        dependencies: {
          'codec-wrapper': '^2.5.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/codec-wrapper': {
        version: '2.5.1',
        license: 'LGPL-3.0-or-later',
      },
      'node_modules/analytics-sdk': {
        version: '1.8.3',
        license: 'ISC',
        dependencies: {
          'shared-crypto': '^4.0.2',
          lodash: '^3.10.1',
        },
      },
      'node_modules/cart-rules': {
        version: '2.0.0',
        license: 'MIT',
        dependencies: {
          'promo-engine': '^1.1.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/promo-engine': {
        version: '1.1.0',
        license: 'MIT',
        dependencies: {
          'tax-helper': '^1.0.4',
        },
      },
      'node_modules/tax-helper': {
        version: '1.0.4',
        license: 'MIT',
        dependencies: {
          'cart-rules': '^2.0.0',
        },
      },
      'node_modules/shared-crypto': {
        version: '4.0.2',
        license: 'MIT',
      },
      'node_modules/lodash': {
        version: '4.17.21',
        license: 'MIT',
      },
      'node_modules/analytics-sdk/node_modules/lodash': {
        version: '3.10.1',
        license: 'MIT',
      },
    },
  },
  null,
  2
);

function extractTrapKey(targetName: string): string {
  return targetName.trim().toLowerCase();
}

function toTrapItems(report: ProjectRiskReport, severity: 'high' | 'medium'): ReleaseDiffTrapItem[] {
  return report.findings
    .filter((f) => f.category === 'license-trap' && f.severity === severity)
    .map((f) => ({
      targetName: f.targetName,
      title: f.title,
      severity,
      pathNames: f.pathNames,
      culpritDirectPackage: f.pathNames.length >= 2 ? f.pathNames[1] : f.targetName,
      recommendedCutPoint: f.recommendedCutPoint?.name ?? null,
    }));
}

function extractLoopSignatures(report: ProjectRiskReport): string[] {
  return report.findings
    .filter((f) => f.category === 'circular-loop')
    .map((f) => f.pathNames.join(' → '));
}

function extractDuplicateTitles(report: ProjectRiskReport): string[] {
  return report.findings
    .filter((f) => f.category === 'duplicate-version')
    .map((f) => f.title);
}

/**
 * Pure Release-to-Release Time-Travel Diff engine.
 * Takes a `runAuditForGraph` loader callback so it runs identically in:
 *  - Browser (via isolated `@relate/relate-wasm` instances with zero server calls)
 *  - CLI / MCP / Tests (via native `@relate/relate` C-ABI engine)
 */
export async function diffProjectManifests(options: {
  beforeRaw: string;
  beforeFileName: string;
  afterRaw: string;
  afterFileName: string;
  maxPackages?: number;
  auditGraph: (graph: ParsedProjectGraph) => Promise<ProjectRiskReport> | ProjectRiskReport;
}): Promise<ReleaseDiffReport> {
  const t0 = performance.now();
  const maxPackages = options.maxPackages ?? 50000;

  const beforeParsed = parseProjectManifest(options.beforeRaw, options.beforeFileName, {
    maxPackages,
  });
  if (beforeParsed.error || !beforeParsed.graph) {
    throw new Error(`Baseline manifest error: ${beforeParsed.error || 'Could not parse file.'}`);
  }

  const afterParsed = parseProjectManifest(options.afterRaw, options.afterFileName, {
    maxPackages,
  });
  if (afterParsed.error || !afterParsed.graph) {
    throw new Error(`Candidate manifest error: ${afterParsed.error || 'Could not parse file.'}`);
  }

  const beforeGraph = beforeParsed.graph;
  const afterGraph = afterParsed.graph;

  const beforeReport = await options.auditGraph(beforeGraph);
  const afterReport = await options.auditGraph(afterGraph);

  const beforeLibIds = new Map(
    beforeGraph.nodes.filter((n) => !n.isRoot).map((n) => [n.id, n.displayName])
  );
  const afterLibIds = new Map(
    afterGraph.nodes.filter((n) => !n.isRoot).map((n) => [n.id, n.displayName])
  );

  const addedLibraries: string[] = [];
  for (const [id, name] of afterLibIds.entries()) {
    if (!beforeLibIds.has(id)) addedLibraries.push(name);
  }
  const removedLibraries: string[] = [];
  for (const [id, name] of beforeLibIds.entries()) {
    if (!afterLibIds.has(id)) removedLibraries.push(name);
  }

  const beforeStrict = toTrapItems(beforeReport, 'high');
  const afterStrict = toTrapItems(afterReport, 'high');
  const beforeStrictKeys = new Set(beforeStrict.map((t) => extractTrapKey(t.targetName)));
  const afterStrictKeys = new Set(afterStrict.map((t) => extractTrapKey(t.targetName)));

  const newStrictTraps = afterStrict.filter((t) => !beforeStrictKeys.has(extractTrapKey(t.targetName)));
  const resolvedStrictTraps = beforeStrict.filter((t) => !afterStrictKeys.has(extractTrapKey(t.targetName)));

  const beforeReview = toTrapItems(beforeReport, 'medium');
  const afterReview = toTrapItems(afterReport, 'medium');
  const beforeReviewKeys = new Set(beforeReview.map((t) => extractTrapKey(t.targetName)));
  const afterReviewKeys = new Set(afterReview.map((t) => extractTrapKey(t.targetName)));

  const newReviewRisks = afterReview.filter((t) => !beforeReviewKeys.has(extractTrapKey(t.targetName)));
  const resolvedReviewRisks = beforeReview.filter((t) => !afterReviewKeys.has(extractTrapKey(t.targetName)));

  const beforeLoops = new Set(extractLoopSignatures(beforeReport));
  const afterLoops = new Set(extractLoopSignatures(afterReport));
  const newCircularLoops = Array.from(afterLoops).filter((l) => !beforeLoops.has(l));
  const resolvedCircularLoops = Array.from(beforeLoops).filter((l) => !afterLoops.has(l));

  const beforeDups = new Set(extractDuplicateTitles(beforeReport));
  const afterDups = extractDuplicateTitles(afterReport);
  const newDuplicates = afterDups.filter((d) => !beforeDups.has(d));

  const culpritDirectPackages = Array.from(
    new Set(
      [...newStrictTraps, ...newReviewRisks]
        .map((t) => t.culpritDirectPackage)
        .filter((x): x is string => Boolean(x))
    )
  );

  let verdict: 'REGRESSION' | 'IMPROVED' | 'CLEAN_CHANGE' = 'CLEAN_CHANGE';
  if (newStrictTraps.length > 0 || newCircularLoops.length > 0 || newReviewRisks.length > 0) {
    verdict = 'REGRESSION';
  } else if (resolvedStrictTraps.length > 0 || resolvedReviewRisks.length > 0 || resolvedCircularLoops.length > 0) {
    verdict = 'IMPROVED';
  }

  let plainEnglishHeadline = 'No new license or structural regressions introduced';
  let plainEnglishVerdict = `Compared ${beforeGraph.projectName} (${beforeReport.totalLibraries} libraries) against ${afterGraph.projectName} (${afterReport.totalLibraries} libraries): +${addedLibraries.length} added, -${removedLibraries.length} removed, 0 new strict traps.`;

  if (verdict === 'REGRESSION') {
    const parts: string[] = [];
    if (newStrictTraps.length > 0) {
      parts.push(
        `${newStrictTraps.length} new strict license ${newStrictTraps.length === 1 ? 'trap' : 'traps'}`
      );
    }
    if (newReviewRisks.length > 0) {
      parts.push(
        `${newReviewRisks.length} new review ${newReviewRisks.length === 1 ? 'license' : 'licenses'}`
      );
    }
    if (newCircularLoops.length > 0) {
      parts.push(
        `${newCircularLoops.length} new circular ${newCircularLoops.length === 1 ? 'loop' : 'loops'}`
      );
    }
    plainEnglishHeadline = `Regression detected: ${parts.join(', ')}`;
    plainEnglishVerdict = culpritDirectPackages.length > 0
      ? `The candidate release introduces ${parts.join(' and ')} via direct dependency ${culpritDirectPackages.join(', ')}. Block merge or swap the cleanest cut-point before shipping.`
      : `The candidate release introduces ${parts.join(' and ')} across ${addedLibraries.length} added libraries.`;
  } else if (verdict === 'IMPROVED') {
    plainEnglishHeadline = `Compliance improved: ${resolvedStrictTraps.length + resolvedReviewRisks.length} license risk(s) resolved`;
    plainEnglishVerdict = `Great news — the candidate release eliminates ${resolvedStrictTraps.length} strict trap(s), ${resolvedReviewRisks.length} review risk(s), and ${resolvedCircularLoops.length} loop(s) with zero new regressions.`;
  }

  return {
    verdict,
    before: {
      projectName: beforeGraph.projectName,
      formatLabel: beforeGraph.formatLabel,
      totalLibraries: beforeReport.totalLibraries,
      strictLicenseCount: beforeReport.strictLicenseCount,
      reviewLicenseCount: beforeReport.reviewLicenseCount,
      duplicateGroupCount: beforeReport.duplicateGroupCount,
      circularLoopCount: beforeReport.circularLoopCount,
    },
    after: {
      projectName: afterGraph.projectName,
      formatLabel: afterGraph.formatLabel,
      totalLibraries: afterReport.totalLibraries,
      strictLicenseCount: afterReport.strictLicenseCount,
      reviewLicenseCount: afterReport.reviewLicenseCount,
      duplicateGroupCount: afterReport.duplicateGroupCount,
      circularLoopCount: afterReport.circularLoopCount,
    },
    addedLibraries,
    removedLibraries,
    newStrictTraps,
    resolvedStrictTraps,
    newReviewRisks,
    resolvedReviewRisks,
    newCircularLoops,
    resolvedCircularLoops,
    newDuplicates,
    culpritDirectPackages,
    plainEnglishHeadline,
    plainEnglishVerdict,
    cypherUsed: RELEASE_DIFF_CYPHER,
    elapsedMs: Number((performance.now() - t0).toFixed(2)),
  };
}

export function runAuditOnSingleExecutor(executor: AuditExecutor): ProjectRiskReport {
  return runProjectRiskAudit(executor);
}
