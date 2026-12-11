import { isRelateNodeWire, isRelateRelWire } from './graphModel';
import type { JsonValue, RelateQueryResult } from './types';

export type FindingSeverity = 'high' | 'medium' | 'info';
export type FindingCategory =
  | 'license-trap'
  | 'security-advisory'
  | 'duplicate-version'
  | 'weak-spot'
  | 'circular-loop';

export interface CutPointRecommendation {
  nodeId: number;
  name: string;
  otherDependents: number;
  plainEnglishTip: string;
}

export interface AuditFinding {
  id: string;
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  plainEnglishSummary: string;
  whyItMatters: string;
  pathNames: string[];
  targetNodeId: number | null;
  targetName: string;
  recommendedCutPoint?: CutPointRecommendation | null;
  highlightedNodeIds: number[];
  highlightedEdgeIds: number[];
  cypherUsed: string;
}

export interface ProjectRiskReport {
  totalLibraries: number;
  totalLinks: number;
  strictLicenseCount: number;
  reviewLicenseCount: number;
  advisoryCount: number;
  highAdvisoryCount: number;
  duplicateGroupCount: number;
  circularLoopCount: number;
  disconnectedCount: number;
  topBlastRadiusName: string | null;
  topBlastRadiusCount: number;
  findings: AuditFinding[];
  plainEnglishHeadline: string;
  plainEnglishVerdict: string;
}

export interface AuditExecutor {
  execute(
    query: string,
    params?: Record<string, unknown> | null,
    options?: { readOnly?: boolean; silentTelemetry?: boolean }
  ): RelateQueryResult;
}

export const AUDIT_QUERIES = {
  counts: `
    MATCH (n)
    OPTIONAL MATCH (n)-[r]->()
    RETURN count(DISTINCT n) AS totalNodes, count(DISTINCT r) AS totalEdges
  `.trim(),

  strictLicenses: `
    MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(risky)
    WHERE risky.licenseRisk IN ['strict', 'review']
    RETURN risky, p, length(p) AS depth
    ORDER BY depth ASC
    LIMIT 24
  `.trim(),

  directStrictFallback: `
    MATCH (risky)
    WHERE risky.licenseRisk IN ['strict', 'review'] AND coalesce(risky.isRoot, false) = false
    RETURN risky
    LIMIT 20
  `.trim(),

  securityAdvisories: `
    MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..8]->(vuln:Library)
    WHERE vuln.advisoryId IS NOT NULL AND vuln.advisoryId <> ''
    RETURN vuln, p, length(p) AS depth
    ORDER BY depth ASC
    LIMIT 24
  `.trim(),

  directAdvisoryFallback: `
    MATCH (vuln:Library)
    WHERE vuln.advisoryId IS NOT NULL AND vuln.advisoryId <> ''
    RETURN vuln
    LIMIT 20
  `.trim(),

  duplicateVersions: `
    MATCH (lib:Library)
    WITH lib.baseName AS baseName, collect(DISTINCT lib.version) AS versions, collect(lib) AS nodes
    WHERE baseName IS NOT NULL AND size(versions) > 1
    RETURN baseName, versions, nodes
    ORDER BY size(versions) DESC
    LIMIT 12
  `.trim(),

  weakSpots: `
    MATCH (upstream)-[:DEPENDS_ON]->(target:Library)
    WITH target, count(DISTINCT upstream) AS impactedCount
    WHERE impactedCount >= 2
    RETURN target, impactedCount
    ORDER BY impactedCount DESC
    LIMIT 8
  `.trim(),

  circularLoops: `
    MATCH p = (a:Library)-[:DEPENDS_ON]->(b:Library)-[:DEPENDS_ON]->(a)
    WHERE id(a) < id(b)
    RETURN a, p
    LIMIT 6
  `.trim(),

  circularLoops3Hop: `
    MATCH p = (a:Library)-[:DEPENDS_ON]->(b:Library)-[:DEPENDS_ON]->(c:Library)-[:DEPENDS_ON]->(a)
    WHERE id(a) < id(b) AND id(a) < id(c) AND id(b) <> id(c)
    RETURN a, p
    LIMIT 6
  `.trim(),

  disconnectedLibraries: `
    MATCH (all:Library)
    WITH count(DISTINCT all) AS totalLibs
    OPTIONAL MATCH (root:YourApp)
    OPTIONAL MATCH SHORTEST 1 (root)-[:DEPENDS_ON*1..8]->(r:Library)
    WITH totalLibs, count(DISTINCT r) AS reachableLibs
    RETURN CASE WHEN totalLibs > reachableLibs THEN totalLibs - reachableLibs ELSE 0 END AS disconnectedCount
  `.trim(),
};

function extractPathDetails(pathVal: JsonValue): {
  names: string[];
  nodeIds: number[];
  edgeIds: number[];
} {
  const names: string[] = [];
  const nodeIds: number[] = [];
  const edgeIds: number[] = [];

  if (!Array.isArray(pathVal)) {
    return { names, nodeIds, edgeIds };
  }

  for (const item of pathVal) {
    if (isRelateNodeWire(item)) {
      nodeIds.push(item.id);
      names.push(String(item.properties.name ?? item.properties.baseName ?? `#${item.id}`));
    } else if (isRelateRelWire(item)) {
      edgeIds.push(item.id);
    }
  }
  return { names, nodeIds, edgeIds };
}

/**
 * Runs deterministic Cypher 25 multi-hop queries directly against Relate WASM
 * and produces a clear, plain-English risk report with exact visual highlight paths.
 */
export function runProjectRiskAudit(executor: AuditExecutor): ProjectRiskReport {
  const countsRes = executor.execute(AUDIT_QUERIES.counts, null, {
    readOnly: true,
    silentTelemetry: true,
  });
  const totalNodes = Number(countsRes.rows[0]?.totalNodes ?? 0);
  const totalLinks = Number(countsRes.rows[0]?.totalEdges ?? 0);

  if (totalNodes === 0) {
    return {
      totalLibraries: 0,
      totalLinks: 0,
      strictLicenseCount: 0,
      reviewLicenseCount: 0,
      advisoryCount: 0,
      highAdvisoryCount: 0,
      duplicateGroupCount: 0,
      circularLoopCount: 0,
      disconnectedCount: 0,
      topBlastRadiusName: null,
      topBlastRadiusCount: 0,
      findings: [],
      plainEnglishHeadline: 'No project loaded yet',
      plainEnglishVerdict:
        'Drop a project file from your computer or add libraries manually to check for hidden license traps, offline CVEs, duplicate versions, and weak spots.',
    };
  }

  const findings: AuditFinding[] = [];
  const seenRiskyNodeIds = new Set<number>();
  let strictLicenseCount = 0;
  let reviewLicenseCount = 0;

  // 1. Multi-hop License Traps (up to 6 layers deep)
  const licenseRes = executor.execute(AUDIT_QUERIES.strictLicenses, null, {
    readOnly: true,
    silentTelemetry: true,
  });

  for (const row of licenseRes.rows) {
    const risky = row.risky;
    if (!isRelateNodeWire(risky) || seenRiskyNodeIds.has(risky.id)) continue;
    seenRiskyNodeIds.add(risky.id);

    const riskLevel = String(risky.properties.licenseRisk ?? 'review');
    const license = String(risky.properties.license ?? 'Restricted');
    const libName = String(risky.properties.name ?? risky.properties.baseName ?? 'Library');
    const depth = Number(row.depth ?? 1);
    const explanation = String(
      risky.properties.licenseExplanation ??
        'This license comes with legal rules you should review before sharing your software.'
    );
    const pathInfo = extractPathDetails(row.p);

    const isStrict = riskLevel === 'strict';
    if (isStrict) strictLicenseCount += 1;
    else reviewLicenseCount += 1;

    // Relate Cut-Point Analysis: for multi-hop chains, find the cleanest intermediate library to replace
    let recommendedCutPoint: CutPointRecommendation | null = null;
    if (pathInfo.nodeIds.length >= 3) {
      // Candidate intermediate nodes (exclude index 0 which is YourApp, and last index which is the leaf)
      let bestCandidate: CutPointRecommendation | null = null;
      for (let idx = pathInfo.nodeIds.length - 2; idx >= 1; idx -= 1) {
        const candId = pathInfo.nodeIds[idx];
        const candName = pathInfo.names[idx] ?? 'Library';
        const depRes = executor.execute(
          `MATCH (u)-[:DEPENDS_ON]->(c) WHERE id(c) = $cid RETURN count(DISTINCT u) AS upstreamCount`,
          { cid: candId },
          { readOnly: true, silentTelemetry: true }
        );
        const upstreamCount = Number(depRes.rows[0]?.upstreamCount ?? 1);
        const otherDependents = Math.max(0, upstreamCount - 1);
        if (!bestCandidate || otherDependents < bestCandidate.otherDependents) {
          const impactPhrase =
            otherDependents === 0
              ? 'no other libraries depend on it'
              : `only ${otherDependents} other ${otherDependents === 1 ? 'part' : 'parts'} of your project rely on it`;
          bestCandidate = {
            nodeId: candId,
            name: candName,
            otherDependents,
            plainEnglishTip: `Cleanest place to replace: ${candName} (${impactPhrase}).`,
          };
        }
      }
      recommendedCutPoint = bestCandidate;
    }

    const layerText = depth === 1 ? 'directly in your project' : `${depth} layers deep inside your project`;
    findings.push({
      id: `license-${risky.id}`,
      category: 'license-trap',
      severity: isStrict ? 'high' : 'medium',
      title: isStrict
        ? `Strict license found: ${libName} (${license})`
        : `License worth reviewing: ${libName} (${license})`,
      plainEnglishSummary: `Your app relies on ${libName} (${layerText}), which carries a ${license} license.`,
      whyItMatters: explanation,
      pathNames: pathInfo.names,
      targetNodeId: risky.id,
      targetName: libName,
      recommendedCutPoint,
      highlightedNodeIds: pathInfo.nodeIds.length > 0 ? pathInfo.nodeIds : [risky.id],
      highlightedEdgeIds: pathInfo.edgeIds,
      cypherUsed: AUDIT_QUERIES.strictLicenses,
    });
  }

  // Fallback for manually added risky libraries without a root app node yet
  if (seenRiskyNodeIds.size === 0) {
    const fallbackRes = executor.execute(AUDIT_QUERIES.directStrictFallback, null, {
      readOnly: true,
      silentTelemetry: true,
    });
    for (const row of fallbackRes.rows) {
      const risky = row.risky;
      if (!isRelateNodeWire(risky) || seenRiskyNodeIds.has(risky.id)) continue;
      seenRiskyNodeIds.add(risky.id);
      const riskLevel = String(risky.properties.licenseRisk ?? 'review');
      const license = String(risky.properties.license ?? 'Restricted');
      const libName = String(risky.properties.name ?? 'Library');
      const isStrict = riskLevel === 'strict';
      if (isStrict) strictLicenseCount += 1;
      else reviewLicenseCount += 1;

      findings.push({
        id: `license-${risky.id}`,
        category: 'license-trap',
        severity: isStrict ? 'high' : 'medium',
        title: isStrict
          ? `Strict license found: ${libName} (${license})`
          : `License worth reviewing: ${libName} (${license})`,
        plainEnglishSummary: `${libName} is currently in your workspace with a ${license} license.`,
        whyItMatters: String(
          risky.properties.licenseExplanation ??
            'Review these license terms before shipping your product.'
        ),
        pathNames: [libName],
        targetNodeId: risky.id,
        targetName: libName,
        highlightedNodeIds: [risky.id],
        highlightedEdgeIds: [],
        cypherUsed: AUDIT_QUERIES.directStrictFallback,
      });
    }
  }

  // 1b. Multi-hop Offline OSV.dev Security Advisories (CVE / GHSA / RUSTSEC / PYSEC)
  const seenAdvisoryNodeIds = new Set<number>();
  let advisoryCount = 0;
  let highAdvisoryCount = 0;

  const advRes = executor.execute(AUDIT_QUERIES.securityAdvisories, null, {
    readOnly: true,
    silentTelemetry: true,
  });

  const pushAdvisoryFinding = (
    vuln: ReturnType<typeof isRelateNodeWire> extends true ? never : { id: number; properties: Record<string, JsonValue> },
    pathInfo: { names: string[]; nodeIds: number[]; edgeIds: number[] },
    depth: number,
    cypherUsed: string
  ) => {
    const osvId = String(vuln.properties.advisoryId ?? '');
    if (!osvId) return;
    const cve = String(vuln.properties.advisoryCve ?? '');
    const sevRaw = String(vuln.properties.advisorySeverity ?? 'medium');
    const fixed = String(vuln.properties.advisoryFixed ?? '');
    const summary = String(vuln.properties.advisorySummary ?? 'Known upstream advisory matched offline.');
    const libName = String(vuln.properties.name ?? vuln.properties.baseName ?? 'Library');

    const severity: FindingSeverity = sevRaw === 'high' ? 'high' : sevRaw === 'low' ? 'info' : 'medium';
    advisoryCount += 1;
    if (severity === 'high') highAdvisoryCount += 1;

    let recommendedCutPoint: CutPointRecommendation | null = null;
    if (pathInfo.nodeIds.length >= 3) {
      let bestCandidate: CutPointRecommendation | null = null;
      for (let idx = pathInfo.nodeIds.length - 2; idx >= 1; idx -= 1) {
        const candId = pathInfo.nodeIds[idx];
        const candName = pathInfo.names[idx] ?? 'Library';
        const depRes = executor.execute(
          `MATCH (u)-[:DEPENDS_ON]->(c) WHERE id(c) = $cid RETURN count(DISTINCT u) AS upstreamCount`,
          { cid: candId },
          { readOnly: true, silentTelemetry: true }
        );
        const upstreamCount = Number(depRes.rows[0]?.upstreamCount ?? 1);
        const otherDependents = Math.max(0, upstreamCount - 1);
        if (!bestCandidate || otherDependents < bestCandidate.otherDependents) {
          bestCandidate = {
            nodeId: candId,
            name: candName,
            otherDependents,
            plainEnglishTip: fixed
              ? `Upgrade or replace ${candName} to pull ${libName} >= ${fixed}.`
              : `Cleanest choke-point to cut this advisory chain: ${candName}.`,
          };
        }
      }
      recommendedCutPoint = bestCandidate;
    }

    const badge = cve ? `${osvId} / ${cve}` : osvId;
    const layerText = depth <= 1 ? 'directly in your project' : `${depth} hops deep inside your project`;
    findings.push({
      id: `advisory-${vuln.id}-${osvId}`,
      category: 'security-advisory',
      severity,
      title: `Offline OSV advisory (${badge}): ${libName}`,
      plainEnglishSummary: `${libName} sits ${layerText}. ${summary}${fixed ? ` Fixed in ${fixed}.` : ''}`,
      whyItMatters:
        'Matched 100% locally against Meridian’s compiled OSV.dev advisory index — zero lockfile data left your machine.',
      pathNames: pathInfo.names.length > 0 ? pathInfo.names : [libName],
      targetNodeId: vuln.id,
      targetName: libName,
      recommendedCutPoint,
      highlightedNodeIds: pathInfo.nodeIds.length > 0 ? pathInfo.nodeIds : [vuln.id],
      highlightedEdgeIds: pathInfo.edgeIds,
      cypherUsed,
    });
  };

  for (const row of advRes.rows) {
    const vuln = row.vuln;
    if (!isRelateNodeWire(vuln) || seenAdvisoryNodeIds.has(vuln.id)) continue;
    seenAdvisoryNodeIds.add(vuln.id);
    const depth = Number(row.depth ?? 1);
    const pathInfo = extractPathDetails(row.p);
    pushAdvisoryFinding(vuln, pathInfo, depth, AUDIT_QUERIES.securityAdvisories);
  }

  if (seenAdvisoryNodeIds.size === 0) {
    const advFallback = executor.execute(AUDIT_QUERIES.directAdvisoryFallback, null, {
      readOnly: true,
      silentTelemetry: true,
    });
    for (const row of advFallback.rows) {
      const vuln = row.vuln;
      if (!isRelateNodeWire(vuln) || seenAdvisoryNodeIds.has(vuln.id)) continue;
      seenAdvisoryNodeIds.add(vuln.id);
      pushAdvisoryFinding(vuln, { names: [String(vuln.properties.name ?? 'Library')], nodeIds: [vuln.id], edgeIds: [] }, 1, AUDIT_QUERIES.directAdvisoryFallback);
    }
  }

  // 2. Duplicate Version Conflicts
  const dupRes = executor.execute(AUDIT_QUERIES.duplicateVersions, null, {
    readOnly: true,
    silentTelemetry: true,
  });
  let duplicateGroupCount = 0;

  for (const row of dupRes.rows) {
    const baseName = String(row.baseName ?? '');
    const versions = Array.isArray(row.versions) ? row.versions.map((v) => String(v)) : [];
    const rawNodes = Array.isArray(row.nodes)
      ? (row.nodes as unknown[]).filter(isRelateNodeWire)
      : [];
    if (!baseName || versions.length < 2) continue;

    duplicateGroupCount += 1;
    const nodeIds = rawNodes.map((n) => n.id);
    const parentTrace = executor.execute(
      `MATCH p = (parent)-[:DEPENDS_ON]->(lib:Library {baseName: $baseName}) RETURN p LIMIT 20`,
      { baseName },
      { readOnly: true, silentTelemetry: true }
    );
    const hiNodes =
      parentTrace.matchedNodeIds.length > 0 ? parentTrace.matchedNodeIds : nodeIds;
    const hiEdges = parentTrace.matchedEdgeIds;

    findings.push({
      id: `duplicate-${baseName}`,
      category: 'duplicate-version',
      severity: 'medium',
      title: `Duplicate versions of ${baseName} (${versions.length} copies)`,
      plainEnglishSummary: `Your project installs ${versions.length} separate versions of ${baseName} (${versions.join(', ')}) at the same time.`,
      whyItMatters:
        'Multiple versions of the same building block bloat your app size and can cause hard-to-find behavior mismatches.',
      pathNames: versions.map((v) => `${baseName} ${v}`),
      targetNodeId: rawNodes[0]?.id ?? null,
      targetName: rawNodes[0] ? String(rawNodes[0].properties.name ?? baseName) : baseName,
      highlightedNodeIds: hiNodes,
      highlightedEdgeIds: hiEdges,
      cypherUsed: AUDIT_QUERIES.duplicateVersions,
    });
  }

  // 3. Biggest Weak Spots (Blast Radius Hubs)
  const weakRes = executor.execute(AUDIT_QUERIES.weakSpots, null, {
    readOnly: true,
    silentTelemetry: true,
  });
  let topBlastRadiusName: string | null = null;
  let topBlastRadiusCount = 0;

  for (const row of weakRes.rows.slice(0, 5)) {
    const target = row.target;
    const impactedCount = Number(row.impactedCount ?? 0);
    if (!isRelateNodeWire(target) || impactedCount < 2) continue;

    const targetName = String(target.properties.name ?? target.properties.baseName ?? 'Library');
    if (impactedCount > topBlastRadiusCount) {
      topBlastRadiusCount = impactedCount;
      topBlastRadiusName = targetName;
    }

    const blastTrace = executor.execute(
      `MATCH p = (u)-[:DEPENDS_ON]->(t) WHERE id(t) = $nid RETURN p LIMIT 25`,
      { nid: target.id },
      { readOnly: true, silentTelemetry: true }
    );
    // Fallback if Relate uses property id matching rather than internal id()
    const uid = String(target.properties.id ?? '');
    const pathTrace =
      blastTrace.error || blastTrace.matchedNodeIds.length === 0
        ? executor.execute(
            `MATCH p = (u)-[:DEPENDS_ON]->(t {id: $uid}) RETURN p LIMIT 25`,
            { uid },
            { readOnly: true, silentTelemetry: true }
          )
        : blastTrace;

    findings.push({
      id: `weakspot-${target.id}`,
      category: 'weak-spot',
      severity: impactedCount >= 6 ? 'high' : 'info',
      title: `Major weak spot: ${targetName} (${impactedCount} parts rely on it)`,
      plainEnglishSummary: `${impactedCount} different parts of your project depend on ${targetName}, directly or through other libraries.`,
      whyItMatters:
        'If this single library breaks, stops getting updates, or has a security bug, all of those connected pieces are affected at once.',
      pathNames: [targetName],
      targetNodeId: target.id,
      targetName,
      highlightedNodeIds:
        pathTrace.matchedNodeIds.length > 0 ? pathTrace.matchedNodeIds : [target.id],
      highlightedEdgeIds: pathTrace.matchedEdgeIds,
      cypherUsed: AUDIT_QUERIES.weakSpots,
    });
  }

  // 4. Circular Loops (symmetry-broken 2-hop + 3-hop cycle detection; fast on dense Cargo/npm DAGs)
  const cycleRes2 = executor.execute(AUDIT_QUERIES.circularLoops, null, {
    readOnly: true,
    silentTelemetry: true,
  });
  const cycleRes3 =
    totalLinks <= 2500
      ? executor.execute(AUDIT_QUERIES.circularLoops3Hop, null, {
          readOnly: true,
          silentTelemetry: true,
        })
      : { rows: [] };
  const cycleRows = [...cycleRes2.rows, ...cycleRes3.rows];
  let circularLoopCount = 0;
  const seenCycles = new Set<string>();

  for (const row of cycleRows) {
    const pathInfo = extractPathDetails(row.p);
    if (pathInfo.names.length < 3) continue;
    const sig = Array.from(new Set(pathInfo.nodeIds))
      .sort((a, b) => a - b)
      .join('-');
    if (seenCycles.has(sig)) continue;
    seenCycles.add(sig);
    circularLoopCount += 1;

    findings.push({
      id: `cycle-${sig}`,
      category: 'circular-loop',
      severity: 'medium',
      title: `Circular loop detected involving ${pathInfo.names[0]}`,
      plainEnglishSummary: `These libraries depend on each other in a closed circle: ${pathInfo.names.join(' → ')}.`,
      whyItMatters:
        'Circular loops can cause confusing startup bugs and make updating any single library much harder.',
      pathNames: pathInfo.names,
      targetNodeId: pathInfo.nodeIds[0] ?? null,
      targetName: pathInfo.names[0] ?? 'Library',
      highlightedNodeIds: pathInfo.nodeIds,
      highlightedEdgeIds: pathInfo.edgeIds,
      cypherUsed: AUDIT_QUERIES.circularLoops,
    });
  }

  // 5. Disconnected libraries (useful during Safe Test removal!)
  const discRes = executor.execute(AUDIT_QUERIES.disconnectedLibraries, null, {
    readOnly: true,
    silentTelemetry: true,
  });
  const disconnectedCount = Number(discRes.rows[0]?.disconnectedCount ?? 0);

  // Sort high severity findings first
  const sevOrder: Record<FindingSeverity, number> = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);

  const totalLibraries = Math.max(0, totalNodes - 1);
  let plainEnglishHeadline = 'Your project looks healthy';
  let plainEnglishVerdict =
    'No strict license traps or duplicate version conflicts were found across your loaded libraries.';

  if (strictLicenseCount > 0 || highAdvisoryCount > 0) {
    const parts: string[] = [];
    if (strictLicenseCount > 0) {
      parts.push(`${strictLicenseCount} strict ${strictLicenseCount === 1 ? 'license' : 'licenses'}`);
    }
    if (advisoryCount > 0) {
      parts.push(`${advisoryCount} offline OSV ${advisoryCount === 1 ? 'advisory' : 'advisories'}`);
    }
    plainEnglishHeadline = `${parts.join(' & ')} need attention`;
    plainEnglishVerdict = `We traced your project layers offline and spotted ${parts.join(' and ')}${
      duplicateGroupCount > 0
        ? ` along with ${duplicateGroupCount} duplicate version ${
            duplicateGroupCount === 1 ? 'conflict' : 'conflicts'
          }`
        : ''
    }. Click any item below to highlight the exact chain or prove a safe swap.`;
  } else if (advisoryCount > 0 || reviewLicenseCount > 0 || duplicateGroupCount > 0 || circularLoopCount > 0) {
    plainEnglishHeadline =
      advisoryCount > 0
        ? `${advisoryCount} offline security ${advisoryCount === 1 ? 'advisory' : 'advisories'} found`
        : 'A few hidden connections are worth reviewing';
    plainEnglishVerdict = `No strict share-alike licenses were found, but we spotted ${advisoryCount} offline advisory item(s), ${reviewLicenseCount} license review item(s), and ${duplicateGroupCount} duplicate version group(s).`;
  }

  return {
    totalLibraries,
    totalLinks,
    strictLicenseCount,
    reviewLicenseCount,
    advisoryCount,
    highAdvisoryCount,
    duplicateGroupCount,
    circularLoopCount,
    disconnectedCount,
    topBlastRadiusName,
    topBlastRadiusCount,
    findings,
    plainEnglishHeadline,
    plainEnglishVerdict,
  };
}

/**
 * Answers common plain-English questions 100% locally in the browser using Relate WASM,
 * returning clear everyday sentences plus the exact highlighted path and optional Cypher proof.
 */
export function answerLocalProjectQuestion(
  question: string,
  report: ProjectRiskReport,
  executor: AuditExecutor
): {
  handledLocally: boolean;
  answer: string;
  cypher: string;
  matchedNodeIds: number[];
  matchedEdgeIds: number[];
} {
  const q = question.toLowerCase().trim();

  if (/\b(cve|cves|vuln|vulnerab|advis|security|ghsa|rustsec|pysec|osv)\b/.test(q)) {
    const advFindings = report.findings.filter((f) => f.category === 'security-advisory');
    if (advFindings.length === 0) {
      return {
        handledLocally: true,
        answer:
          'No known advisories from Meridian’s offline OSV.dev snapshot matched the libraries in this project.',
        cypher: AUDIT_QUERIES.securityAdvisories,
        matchedNodeIds: [],
        matchedEdgeIds: [],
      };
    }
    const list = advFindings
      .slice(0, 4)
      .map((f) => `${f.title}${f.pathNames.length > 1 ? ` (${f.pathNames.join(' → ')})` : ''}`)
      .join('; ');
    return {
      handledLocally: true,
      answer: `Matched ${advFindings.length} offline OSV advisory item(s) with zero network calls: ${list}.`,
      cypher: AUDIT_QUERIES.securityAdvisories,
      matchedNodeIds: Array.from(new Set(advFindings.flatMap((f) => f.highlightedNodeIds))),
      matchedEdgeIds: Array.from(new Set(advFindings.flatMap((f) => f.highlightedEdgeIds))),
    };
  }

  if (/\b(licenses?|legal|gpl|agpl|traps?|strict|risky?|safe|copyright)\b/.test(q)) {
    const licenseFindings = report.findings.filter((f) => f.category === 'license-trap');
    if (licenseFindings.length === 0) {
      return {
        handledLocally: true,
        answer:
          'Good news — no strict or restricted licenses were found anywhere in your loaded project map.',
        cypher: AUDIT_QUERIES.strictLicenses,
        matchedNodeIds: [],
        matchedEdgeIds: [],
      };
    }
    const summaryList = licenseFindings
      .slice(0, 4)
      .map((f) => `${f.targetName} (${f.pathNames.length > 1 ? `path: ${f.pathNames.join(' → ')}` : f.title})`)
      .join('; ');
    return {
      handledLocally: true,
      answer: `We found ${licenseFindings.length} license item(s) that need attention: ${summaryList}.`,
      cypher: AUDIT_QUERIES.strictLicenses,
      matchedNodeIds: Array.from(new Set(licenseFindings.flatMap((f) => f.highlightedNodeIds))),
      matchedEdgeIds: Array.from(new Set(licenseFindings.flatMap((f) => f.highlightedEdgeIds))),
    };
  }

  if (/\b(duplicates?|conflicts?|multiple|versions?|twice|bloat|same library)\b/.test(q)) {
    const dupFindings = report.findings.filter((f) => f.category === 'duplicate-version');
    if (dupFindings.length === 0) {
      return {
        handledLocally: true,
        answer: 'Every library in your project map appears in a single clean version — no duplicate version conflicts detected.',
        cypher: AUDIT_QUERIES.duplicateVersions,
        matchedNodeIds: [],
        matchedEdgeIds: [],
      };
    }
    return {
      handledLocally: true,
      answer: `We spotted ${dupFindings.length} duplicate library group(s): ${dupFindings
        .slice(0, 4)
        .map((f) => f.plainEnglishSummary)
        .join(' ')}`,
      cypher: AUDIT_QUERIES.duplicateVersions,
      matchedNodeIds: Array.from(new Set(dupFindings.flatMap((f) => f.highlightedNodeIds))),
      matchedEdgeIds: Array.from(new Set(dupFindings.flatMap((f) => f.highlightedEdgeIds))),
    };
  }

  if (/\b(weak|blast|hubs?|critical|important|break|impact|most used|biggest)\b/.test(q)) {
    const weakFindings = report.findings.filter((f) => f.category === 'weak-spot');
    if (weakFindings.length === 0) {
      return {
        handledLocally: true,
        answer:
          'No single hidden library acts as a major bottleneck right now — your connections are evenly spread out.',
        cypher: AUDIT_QUERIES.weakSpots,
        matchedNodeIds: [],
        matchedEdgeIds: [],
      };
    }
    const top = weakFindings[0];
    return {
      handledLocally: true,
      answer: `Your biggest weak spot is ${top.targetName}. ${top.plainEnglishSummary} ${top.whyItMatters}`,
      cypher: AUDIT_QUERIES.weakSpots,
      matchedNodeIds: top.highlightedNodeIds,
      matchedEdgeIds: top.highlightedEdgeIds,
    };
  }

  if (/\b(loops?|cycles?|circular)\b/.test(q)) {
    const loopFindings = report.findings.filter((f) => f.category === 'circular-loop');
    if (loopFindings.length === 0) {
      return {
        handledLocally: true,
        answer: 'No circular dependency loops were found in your project.',
        cypher: AUDIT_QUERIES.circularLoops,
        matchedNodeIds: [],
        matchedEdgeIds: [],
      };
    }
    return {
      handledLocally: true,
      answer: `We found ${loopFindings.length} circular dependency ${
        loopFindings.length === 1 ? 'loop' : 'loops'
      }: ${loopFindings.map((f) => f.plainEnglishSummary).join(' ')}`,
      cypher: AUDIT_QUERIES.circularLoops,
      matchedNodeIds: Array.from(new Set(loopFindings.flatMap((f) => f.highlightedNodeIds))),
      matchedEdgeIds: Array.from(new Set(loopFindings.flatMap((f) => f.highlightedEdgeIds))),
    };
  }

  // Try matching a specific library name mentioned inside the user's question
  const allLibsRes = executor.execute(
    'MATCH (n:Library) RETURN n.baseName AS baseName, n.name AS name, n.id AS uid, n.license AS license LIMIT 160',
    null,
    { readOnly: true, silentTelemetry: true }
  );
  for (const row of allLibsRes.rows) {
    const baseName = String(row.baseName ?? '').toLowerCase();
    const uid = String(row.uid ?? '');
    if (baseName.length >= 2 && q.includes(baseName)) {
      const traceCypher = `MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(t {id: $uid}) RETURN p LIMIT 4`;
      const trace = executor.execute(traceCypher, { uid }, { readOnly: true, silentTelemetry: true });
      const paths = trace.rows
        .map((r) => extractPathDetails(r.p).names.join(' → '))
        .filter(Boolean);
      const lic = String(row.license ?? 'Not listed');
      return {
        handledLocally: true,
        answer:
          paths.length > 0
            ? `${String(row.name)} uses the "${lic}" license and is pulled into your app through: ${paths[0]}.`
            : `${String(row.name)} is in your map with license "${lic}", though no chain currently connects it from your app root.`,
        cypher: traceCypher.replace('$uid', JSON.stringify(uid)),
        matchedNodeIds: trace.matchedNodeIds,
        matchedEdgeIds: trace.matchedEdgeIds,
      };
    }
  }

  return {
    handledLocally: false,
    answer: '',
    cypher: '',
    matchedNodeIds: [],
    matchedEdgeIds: [],
  };
}

export interface LibraryAppTraceResult {
  found: boolean;
  paths: string[][];
  summary: string;
  matchedNodeIds: number[];
  matchedEdgeIds: number[];
}

/**
 * Traces all shortest chains from the main application root down to a specific library via Relate.
 */
export function traceLibraryFromApp(
  executor: AuditExecutor,
  targetInternalId: number,
  targetName: string
): LibraryAppTraceResult {
  const res = executor.execute(
    `MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..7]->(t)
     WHERE id(t) = $tid
     RETURN p, length(p) AS depth
     ORDER BY depth ASC
     LIMIT 4`,
    { tid: targetInternalId },
    { readOnly: true, silentTelemetry: true }
  );

  const paths: string[][] = [];
  const nodeIds = new Set<number>();
  const edgeIds = new Set<number>();

  for (const row of res.rows) {
    const info = extractPathDetails(row.p);
    if (info.names.length > 0) {
      paths.push(info.names);
      info.nodeIds.forEach((id) => nodeIds.add(id));
      info.edgeIds.forEach((id) => edgeIds.add(id));
    }
  }

  if (paths.length === 0) {
    return {
      found: false,
      paths: [],
      summary: `No chain currently connects your main application down to ${targetName}.`,
      matchedNodeIds: [targetInternalId],
      matchedEdgeIds: [],
    };
  }

  const shortest = paths[0];
  const hops = Math.max(1, shortest.length - 1);
  return {
    found: true,
    paths,
    summary: `${targetName} enters your app ${
      hops === 1 ? 'directly' : `${hops} layers deep`
    } through: ${shortest.join(' → ')}.`,
    matchedNodeIds: Array.from(nodeIds),
    matchedEdgeIds: Array.from(edgeIds),
  };
}

/**
 * Builds a clean, executive-ready plain-English audit report suitable for sharing with founders,
 * teammates, or legal reviewers (generated 100% locally in the browser).
 */
export function generatePlainEnglishAuditReport(
  projectName: string,
  report: ProjectRiskReport
): string {
  const lines: string[] = [];
  const dateLabel = new Date().toISOString().slice(0, 10);

  lines.push(`# Meridian Project Health & License Audit — ${projectName}`);
  lines.push(`Generated locally on ${dateLabel} · Zero project files uploaded`);
  lines.push('');
  lines.push(`## Overall Summary`);
  lines.push(`- **Headline:** ${report.plainEnglishHeadline}`);
  lines.push(`- **Summary:** ${report.plainEnglishVerdict}`);
  lines.push(`- **Libraries Inspected:** ${report.totalLibraries}`);
  lines.push(`- **Connections Mapped:** ${report.totalLinks}`);
  lines.push(`- **Strict License Traps:** ${report.strictLicenseCount}`);
  lines.push(`- **Licenses to Review:** ${report.reviewLicenseCount}`);
  lines.push(`- **Offline OSV Security Advisories:** ${report.advisoryCount} (${report.highAdvisoryCount} high)`);
  lines.push(`- **Duplicate Version Groups:** ${report.duplicateGroupCount}`);
  lines.push(`- **Circular Dependency Loops:** ${report.circularLoopCount}`);
  if (report.topBlastRadiusName) {
    lines.push(
      `- **Biggest Weak Spot:** ${report.topBlastRadiusName} (${report.topBlastRadiusCount} parts of your project depend on it)`
    );
  }
  lines.push('');

  const licenseFindings = report.findings.filter((f) => f.category === 'license-trap');
  const advisoryFindings = report.findings.filter((f) => f.category === 'security-advisory');
  const dupFindings = report.findings.filter((f) => f.category === 'duplicate-version');
  const weakFindings = report.findings.filter((f) => f.category === 'weak-spot');
  const loopFindings = report.findings.filter((f) => f.category === 'circular-loop');

  lines.push('## Offline Security Advisories (OSV.dev Snapshot)');
  if (advisoryFindings.length === 0) {
    lines.push('No advisories in Meridian’s offline OSV.dev index matched this project.');
  } else {
    for (const f of advisoryFindings) {
      lines.push(`- **${f.title}**`);
      lines.push(`  - Details: ${f.plainEnglishSummary}`);
      if (f.pathNames.length > 1) {
        lines.push(`  - Connection path: ${f.pathNames.join(' → ')}`);
      }
      if (f.recommendedCutPoint) {
        lines.push(`  - Choke-point fix: ${f.recommendedCutPoint.plainEnglishTip}`);
      }
    }
  }
  lines.push('');

  lines.push('## Hidden License Findings');
  if (licenseFindings.length === 0) {
    lines.push('No strict or review-required licenses were detected across your dependency chains.');
  } else {
    for (const f of licenseFindings) {
      lines.push(`- **${f.title}**`);
      lines.push(`  - What was found: ${f.plainEnglishSummary}`);
      lines.push(`  - Why it matters: ${f.whyItMatters}`);
      if (f.pathNames.length > 1) {
        lines.push(`  - Connection path: ${f.pathNames.join(' → ')}`);
      }
      if (f.recommendedCutPoint) {
        lines.push(`  - Suggested fix: ${f.recommendedCutPoint.plainEnglishTip}`);
      }
    }
  }
  lines.push('');

  lines.push('## Duplicate Versions');
  if (dupFindings.length === 0) {
    lines.push('No duplicate library versions were found.');
  } else {
    for (const f of dupFindings) {
      lines.push(`- **${f.title}**: ${f.plainEnglishSummary}`);
    }
  }
  lines.push('');

  lines.push('## Biggest Weak Spots');
  if (weakFindings.length === 0) {
    lines.push('No single library acts as an outsized dependency bottleneck.');
  } else {
    for (const f of weakFindings) {
      lines.push(`- **${f.title}**: ${f.plainEnglishSummary}`);
    }
  }
  lines.push('');

  if (loopFindings.length > 0) {
    lines.push('## Circular Dependency Loops');
    for (const f of loopFindings) {
      lines.push(`- **${f.title}**: ${f.plainEnglishSummary}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('Audited privately inside the browser using Meridian powered by Relate (Neo4j).');
  return lines.join('\n');
}
