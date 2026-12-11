import { classifyLicense, getRiskLabel } from './dependencyParser';
import { AUDIT_QUERIES, runProjectRiskAudit, type AuditExecutor } from './riskAudit';

export interface TransactionalAuditExecutor extends AuditExecutor {
  begin: () => void;
  rollback: () => void;
  isInTransaction: () => boolean;
}

export interface CandidateTransitiveDep {
  name: string;
  version?: string;
  license?: string;
}

export interface PreInstallGateRequest {
  packageName: string;
  version?: string;
  license?: string;
  parentLibraryName?: string;
  transitiveDeps?: CandidateTransitiveDep[];
}

export type GateVerdict = 'ALLOW' | 'REVIEW' | 'BLOCK';

export interface PreInstallGateResult {
  verdict: GateVerdict;
  candidateName: string;
  candidateVersion: string;
  resolvedLicense: string;
  licenseRisk: 'safe' | 'review' | 'strict' | 'unknown';
  licenseExplanation: string;
  summary: string;
  recommendation: string;
  proofChain: string[];
  cypherUsed: string;
  delta: {
    strictAdded: number;
    reviewAdded: number;
    duplicatesAdded: number;
  };
  rolledBackCleanly: boolean;
  nodesBefore: number;
  nodesAfterRollback: number;
  elapsedMs: number;
  error: string | null;
}

export interface CutPointSimulationResult {
  targetName: string;
  strictBefore: number;
  strictAfter: number;
  reviewBefore: number;
  reviewAfter: number;
  disconnectedLibraries: string[];
  summary: string;
  rolledBackCleanly: boolean;
  nodesBefore: number;
  nodesAfterRollback: number;
  elapsedMs: number;
  error: string | null;
}

const ALLOWED_GATE_LABELS = new Set([
  'SafeLibrary',
  'ReviewLicense',
  'StrictLicense',
  'UnlistedLicense',
]);

function countAllNodes(executor: AuditExecutor): number {
  const res = executor.execute('MATCH (n) RETURN count(n) AS c', undefined, { readOnly: true });
  if (res.error || !res.rows.length) return 0;
  return Number(res.rows[0].c ?? 0);
}

/**
 * Evaluates whether an AI coding agent (or developer) should install a candidate package
 * by running a speculative insert inside a REAL Relate ACID transaction (`db.begin()`),
 * executing Cypher 25 multi-hop risk checks, and rolling back cleanly (`db.rollback()`).
 */
export function evaluatePreInstallGate(
  executor: TransactionalAuditExecutor,
  req: PreInstallGateRequest
): PreInstallGateResult {
  const pkgName = req.packageName.trim();
  const pkgVersion = (req.version ?? '1.0.0').trim() || '1.0.0';
  const lic = classifyLicense(req.license, pkgName);

  if (!pkgName) {
    return {
      verdict: 'REVIEW',
      candidateName: '',
      candidateVersion: pkgVersion,
      resolvedLicense: lic.license,
      licenseRisk: lic.risk,
      licenseExplanation: lic.explanation,
      summary: 'Please provide a package name to evaluate.',
      recommendation: 'Supply a library name (and optional license or transitive chain) to test.',
      proofChain: [],
      cypherUsed: AUDIT_QUERIES.strictLicenses,
      delta: { strictAdded: 0, reviewAdded: 0, duplicatesAdded: 0 },
      rolledBackCleanly: true,
      nodesBefore: countAllNodes(executor),
      nodesAfterRollback: countAllNodes(executor),
      elapsedMs: 0,
      error: 'Package name is required.',
    };
  }

  if (executor.isInTransaction()) {
    const count = countAllNodes(executor);
    return {
      verdict: 'REVIEW',
      candidateName: pkgName,
      candidateVersion: pkgVersion,
      resolvedLicense: lic.license,
      licenseRisk: lic.risk,
      licenseExplanation: lic.explanation,
      summary: 'Finish or undo your active Safe Test before running the Pre-Install Gate.',
      recommendation: 'Click Keep Change or Undo Safely first, then re-run the gate.',
      proofChain: [],
      cypherUsed: AUDIT_QUERIES.strictLicenses,
      delta: { strictAdded: 0, reviewAdded: 0, duplicatesAdded: 0 },
      rolledBackCleanly: true,
      nodesBefore: count,
      nodesAfterRollback: count,
      elapsedMs: 0,
      error: 'Another Safe Test transaction is currently active.',
    };
  }

  const t0 = performance.now();
  const nodesBefore = countAllNodes(executor);
  const beforeAudit = runProjectRiskAudit(executor);

  let afterAudit = beforeAudit;
  let error: string | null = null;
  const insertedIds: string[] = [];

  try {
    executor.begin();

    // Ensure a root app exists inside the speculative tx if workspace is currently empty
    const rootRes = executor.execute(
      'MATCH (r:YourApp) RETURN id(r) AS rid, r.name AS name LIMIT 1',
      undefined,
      { readOnly: true }
    );
    let anchorId: number | null =
      rootRes.rows.length > 0 ? Number(rootRes.rows[0].rid) : null;

    if (anchorId === null) {
      const createdRoot = executor.execute(
        'CREATE (r:YourApp:ProjectRoot $props) RETURN id(r) AS rid',
        {
          props: {
            id: 'app:agent-gate-root',
            name: 'Your App',
            baseName: 'your-app',
            version: '1.0.0',
            license: 'MIT',
            licenseRisk: 'safe',
            isRoot: true,
            isDirect: false,
            depth: 0,
            devOnly: false,
          },
        }
      );
      if (createdRoot.error) throw new Error(createdRoot.error);
      anchorId = Number(createdRoot.rows[0]?.rid);
    }

    // Optionally attach under a specific existing parent library to test deeper transitive chains
    if (req.parentLibraryName && req.parentLibraryName.trim()) {
      const parentLookup = executor.execute(
        'MATCH (p) WHERE toLower(p.baseName) = toLower($name) OR toLower(p.name) = toLower($name) RETURN id(p) AS pid LIMIT 1',
        { name: req.parentLibraryName.trim() },
        { readOnly: true }
      );
      if (parentLookup.rows.length > 0) {
        anchorId = Number(parentLookup.rows[0].pid);
      }
    }

    const candidateUid = `gate:cand:${pkgName.toLowerCase()}@${pkgVersion}`;
    insertedIds.push(candidateUid);
    const primaryLabel = getRiskLabel(lic.risk, false);
    const safeLabel = ALLOWED_GATE_LABELS.has(primaryLabel) ? primaryLabel : 'UnlistedLicense';

    const createCand = executor.execute(
      `CREATE (c:${safeLabel}:Library $props) RETURN id(c) AS cid`,
      {
        props: {
          id: candidateUid,
          name: `${pkgName} ${pkgVersion}`,
          baseName: pkgName,
          version: pkgVersion,
          license: lic.license,
          licenseRisk: lic.risk,
          licenseExplanation: lic.explanation,
          isRoot: false,
          isDirect: !req.parentLibraryName,
          depth: req.parentLibraryName ? 2 : 1,
          devOnly: false,
        },
      }
    );
    if (createCand.error) throw new Error(createCand.error);
    let prevNodeId = Number(createCand.rows[0]?.cid);

    const linkRoot = executor.execute(
      'MATCH (a), (b) WHERE id(a) = $aid AND id(b) = $bid CREATE (a)-[:DEPENDS_ON]->(b)',
      { aid: anchorId, bid: prevNodeId }
    );
    if (linkRoot.error) throw new Error(linkRoot.error);

    // Optional transitive chain attached below the candidate package (e.g. MIT wrapper -> GPL core)
    const transitiveList = req.transitiveDeps ?? [];
    for (let i = 0; i < transitiveList.length; i++) {
      const dep = transitiveList[i];
      const depName = dep.name.trim();
      if (!depName) continue;
      const depVer = (dep.version ?? '1.0.0').trim() || '1.0.0';
      const depLic = classifyLicense(dep.license, depName);
      const depLabelRaw = getRiskLabel(depLic.risk, false);
      const depSafeLabel = ALLOWED_GATE_LABELS.has(depLabelRaw) ? depLabelRaw : 'UnlistedLicense';
      const depUid = `gate:trans:${i}:${depName.toLowerCase()}@${depVer}`;
      insertedIds.push(depUid);

      const createDep = executor.execute(
        `CREATE (d:${depSafeLabel}:Library $props) RETURN id(d) AS did`,
        {
          props: {
            id: depUid,
            name: `${depName} ${depVer}`,
            baseName: depName,
            version: depVer,
            license: depLic.license,
            licenseRisk: depLic.risk,
            licenseExplanation: depLic.explanation,
            isRoot: false,
            isDirect: false,
            depth: (req.parentLibraryName ? 3 : 2) + i,
            devOnly: false,
          },
        }
      );
      if (createDep.error) throw new Error(createDep.error);
      const depNodeId = Number(createDep.rows[0]?.did);

      const linkDep = executor.execute(
        'MATCH (a), (b) WHERE id(a) = $aid AND id(b) = $bid CREATE (a)-[:DEPENDS_ON]->(b)',
        { aid: prevNodeId, bid: depNodeId }
      );
      if (linkDep.error) throw new Error(linkDep.error);
      prevNodeId = depNodeId;
    }

    afterAudit = runProjectRiskAudit(executor);
  } catch (err: unknown) {
    error = err instanceof Error ? err.message : 'Unable to run Relate speculative transaction.';
  } finally {
    if (executor.isInTransaction()) {
      executor.rollback();
    }
  }

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  const nodesAfterRollback = countAllNodes(executor);
  const rolledBackCleanly = nodesAfterRollback === nodesBefore && !executor.isInTransaction();

  const strictAdded = Math.max(0, afterAudit.strictLicenseCount - beforeAudit.strictLicenseCount);
  const reviewAdded = Math.max(0, afterAudit.reviewLicenseCount - beforeAudit.reviewLicenseCount);
  const duplicatesAdded = Math.max(
    0,
    afterAudit.duplicateGroupCount - beforeAudit.duplicateGroupCount
  );

  // Locate proof path from the newly discovered findings matching candidate or transitive deps
  const candidateNamesLower = new Set(
    [pkgName, ...(req.transitiveDeps ?? []).map((d) => d.name)].map((n) => n.trim().toLowerCase())
  );
  const matchedTrap = afterAudit.findings.find(
    (f) =>
      f.category === 'license-trap' &&
      f.pathNames.some((step) =>
        Array.from(candidateNamesLower).some((n) => step.toLowerCase().includes(n))
      )
  );
  const proofChain = matchedTrap?.pathNames ?? [];

  let verdict: GateVerdict = 'ALLOW';
  let summary = '';
  let recommendation = '';

  if (strictAdded > 0 || lic.risk === 'strict') {
    verdict = 'BLOCK';
    const culprit =
      proofChain.length > 0 ? proofChain[proofChain.length - 1] : `${pkgName} ${pkgVersion}`;
    const hopCount = Math.max(1, proofChain.length - 1);
    summary =
      hopCount > 1
        ? `BLOCKED: Installing ${pkgName} pulls in a strict share-alike license (${culprit}) ${hopCount} layers deep.`
        : `BLOCKED: ${pkgName} carries a strict license (${lic.license}) that can force commercial source disclosure.`;
    recommendation =
      'Do not install this package in a proprietary app. Pick a permissive MIT, Apache-2.0, or BSD alternative.';
  } else if (
    reviewAdded > 0 ||
    lic.risk === 'review' ||
    lic.risk === 'unknown' ||
    duplicatesAdded > 0
  ) {
    verdict = 'REVIEW';
    if (reviewAdded > 0 || lic.risk === 'review') {
      summary = `REVIEW NEEDED: ${pkgName} introduces a conditional license (${lic.license}) that requires legal/linking checks.`;
      recommendation =
        'Confirm dynamic linking / notice requirements before approving this dependency.';
    } else if (duplicatesAdded > 0) {
      summary = `REVIEW NEEDED: ${pkgName} ${pkgVersion} introduces a duplicate version alongside another version already in your project.`;
      recommendation =
        'Align on the version already installed in your lockfile to avoid bundle bloat and subtle runtime mismatches.';
    } else {
      summary = `REVIEW NEEDED: No verified license tag was provided or matched offline for ${pkgName}.`;
      recommendation =
        'Verify the package LICENSE file before approving installation in a commercial project.';
    }
  } else {
    verdict = 'ALLOW';
    summary = `ALLOWED: ${pkgName} ${pkgVersion} (${lic.license}) introduces 0 strict licenses, 0 review traps, and 0 version conflicts.`;
    recommendation = 'Safe for the agent or developer to install.';
  }

  return {
    verdict,
    candidateName: pkgName,
    candidateVersion: pkgVersion,
    resolvedLicense: lic.license,
    licenseRisk: lic.risk,
    licenseExplanation: lic.explanation,
    summary,
    recommendation,
    proofChain,
    cypherUsed: AUDIT_QUERIES.strictLicenses,
    delta: { strictAdded, reviewAdded, duplicatesAdded },
    rolledBackCleanly,
    nodesBefore,
    nodesAfterRollback,
    elapsedMs,
    error,
  };
}

/**
 * Simulates removing a cut-point library inside a REAL Relate ACID transaction,
 * measures strict/review license reduction and disconnected libraries, and rolls back cleanly.
 */
export function simulateCutPointRemoval(
  executor: TransactionalAuditExecutor,
  targetName: string
): CutPointSimulationResult {
  const trimmed = targetName.trim();
  const nodesBefore = countAllNodes(executor);
  const beforeAudit = runProjectRiskAudit(executor);
  const t0 = performance.now();

  if (!trimmed) {
    return {
      targetName: '',
      strictBefore: beforeAudit.strictLicenseCount,
      strictAfter: beforeAudit.strictLicenseCount,
      reviewBefore: beforeAudit.reviewLicenseCount,
      reviewAfter: beforeAudit.reviewLicenseCount,
      disconnectedLibraries: [],
      summary: 'Provide a library name to simulate removing.',
      rolledBackCleanly: true,
      nodesBefore,
      nodesAfterRollback: nodesBefore,
      elapsedMs: 0,
      error: 'Target library name is required.',
    };
  }

  if (executor.isInTransaction()) {
    return {
      targetName: trimmed,
      strictBefore: beforeAudit.strictLicenseCount,
      strictAfter: beforeAudit.strictLicenseCount,
      reviewBefore: beforeAudit.reviewLicenseCount,
      reviewAfter: beforeAudit.reviewLicenseCount,
      disconnectedLibraries: [],
      summary: 'Finish or undo the active transaction before simulating a cut-point.',
      rolledBackCleanly: true,
      nodesBefore,
      nodesAfterRollback: nodesBefore,
      elapsedMs: 0,
      error: 'Active transaction already open.',
    };
  }

  let afterAudit = beforeAudit;
  let disconnectedLibraries: string[] = [];
  let resolvedName = trimmed;
  let error: string | null = null;

  try {
    executor.begin();
    const lookup = executor.execute(
      'MATCH (n:Library) WHERE toLower(n.baseName) = toLower($name) OR toLower(n.name) = toLower($name) RETURN id(n) AS nid, n.name AS displayName LIMIT 1',
      { name: trimmed },
      { readOnly: true }
    );
    if (lookup.rows.length === 0) {
      throw new Error(`Library "${trimmed}" was not found in the loaded Relate graph.`);
    }
    const targetId = Number(lookup.rows[0].nid);
    resolvedName = String(lookup.rows[0].displayName ?? trimmed);

    const del = executor.execute('MATCH (n) WHERE id(n) = $nid DETACH DELETE n', {
      nid: targetId,
    });
    if (del.error) throw new Error(del.error);

    afterAudit = runProjectRiskAudit(executor);

    const orphanRes = executor.execute(
      'MATCH (root:YourApp), (lib:Library) WHERE NOT (root)-[:DEPENDS_ON*1..8]->(lib) RETURN lib.name AS name',
      undefined,
      { readOnly: true }
    );
    disconnectedLibraries = orphanRes.rows
      .map((r) => String(r.name ?? ''))
      .filter(Boolean);
  } catch (err: unknown) {
    error = err instanceof Error ? err.message : 'Unable to simulate cut-point removal.';
  } finally {
    if (executor.isInTransaction()) {
      executor.rollback();
    }
  }

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  const nodesAfterRollback = countAllNodes(executor);
  const rolledBackCleanly = nodesAfterRollback === nodesBefore && !executor.isInTransaction();

  const strictRemoved = Math.max(0, beforeAudit.strictLicenseCount - afterAudit.strictLicenseCount);
  const summary = error
    ? error
    : `Removing ${resolvedName} cuts strict licenses from ${beforeAudit.strictLicenseCount} to ${afterAudit.strictLicenseCount} (${strictRemoved} cleared) and disconnects ${disconnectedLibraries.length} downstream ${disconnectedLibraries.length === 1 ? 'library' : 'libraries'}. Relate rolled back cleanly in ${elapsedMs} ms.`;

  return {
    targetName: resolvedName,
    strictBefore: beforeAudit.strictLicenseCount,
    strictAfter: afterAudit.strictLicenseCount,
    reviewBefore: beforeAudit.reviewLicenseCount,
    reviewAfter: afterAudit.reviewLicenseCount,
    disconnectedLibraries,
    summary,
    rolledBackCleanly,
    nodesBefore,
    nodesAfterRollback,
    elapsedMs,
    error,
  };
}
