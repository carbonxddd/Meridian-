#!/usr/bin/env tsx
/**
 * Meridian CLI — Local Relate by Neo4j Dependency & License Gate for Developers, CI/CD, & Coding Agents
 *
 * Commands:
 *   npm run cli -- scan           <manifestPath> [--persist <file.rl>] [--json]
 *   npm run cli -- ingest         <manifestPath> --out <file.rl> [--json]
 *   npm run cli -- gate           <manifestPath> <packageName> [license] [--json]
 *   npm run cli -- cut            <manifestPath> <libraryName> [--json]
 *   npm run cli -- swap           <manifestPath> <libraryName> [--apply [outPath]] [--json]
 *   npm run cli -- diff           <oldManifest> <newManifest> [--json]
 *   npm run cli -- clean          <manifestPath> [outPath]
 *   npm run cli -- query-rl       --db <file.rl> "<CYPHER>" [--json]
 *   npm run cli -- verify-receipt <manifestPath> <receiptJsonPath> [--json]
 *
 * Exit codes:
 *   0 — Safe / Allowed / Verified
 *   1 — Review needed or usage error
 *   2 — Blocked (strict license trap, regression, or tampered receipt)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  evaluatePreInstallGate,
  simulateCutPointRemoval,
} from '../src/engine/agentGate';
import {
  generateComplianceReceipt,
  verifyComplianceReceipt,
  type ComplianceAuditReceipt,
} from '../src/engine/auditReceipt';
import {
  buildCleanedManifestExport,
  buildSwappedManifestExport,
  planRiskCleanup,
} from '../src/engine/manifestCleaner';
import { readSafeManifestFile } from '../src/engine/nodeRelateRuntime';
import {
  appendAuditSnapshotToRl,
  ensureDependencyIndexesNative,
  ingestGraphBatchNative,
  loadManifestIntoNativeRelate,
  openNativeRelateStore,
  queryRlDatabase,
  seedSafeAlternativesNative,
} from '../src/engine/relateNativeStore';
import { parseProjectManifest } from '../src/engine/dependencyParser';
import { diffProjectManifests } from '../src/engine/releaseDiff';
import { runProjectRiskAudit } from '../src/engine/riskAudit';
import {
  detectEcosystemFromFormat,
  proveCompliantSwap,
} from '../src/engine/swapProver';

function printUsage() {
  console.log(`Meridian CLI — Powered by Native Relate by Neo4j (@relate/relate · 100% local, 0 bytes uploaded)

Usage:
  npm run cli -- scan           <manifestPath> [--persist <file.rl>] [--json]
  npm run cli -- ingest         <manifestPath> --out <file.rl> [--json]
  npm run cli -- gate           <manifestPath> <packageName> [license] [--json]
  npm run cli -- cut            <manifestPath> <libraryName> [--json]
  npm run cli -- swap           <manifestPath> <libraryName> [--apply [outPath]] [--json]
  npm run cli -- diff           <oldManifest> <newManifest> [--json]
  npm run cli -- clean          <manifestPath> [outPath]
  npm run cli -- query-rl       --db <file.rl> "<CYPHER>" [--json]
  npm run cli -- verify-receipt <manifestPath> <receiptJsonPath> [--json]

Examples:
  npm run cli -- ingest ./package-lock.json --out ./my_app.rl
  npm run cli -- scan sample-test-project-lock.json --persist ./meridian-audit.rl
  npm run cli -- query-rl --db data/northstar_storefront.rl "MATCH (n:StrictLicense) RETURN n.name, n.license"
  npm run cli -- swap sample-test-project-lock.json document-layout --apply
  npm run cli -- diff old-lock.json new-lock.json`);
}

function extractFlagValue(rawArgs: string[], flag: string): { value: string | null; rest: string[] } {
  const idx = rawArgs.indexOf(flag);
  if (idx === -1) return { value: null, rest: rawArgs };
  const next = rawArgs[idx + 1];
  const hasVal = next !== undefined && !next.startsWith('--');
  const rest = [...rawArgs.slice(0, idx), ...rawArgs.slice(idx + (hasVal ? 2 : 1))];
  return { value: hasVal ? next : '', rest };
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const jsonMode = rawArgs.includes('--json');
  const withoutJson = rawArgs.filter((a) => a !== '--json');
  const persistFlag = extractFlagValue(withoutJson, '--persist');
  const dbFlag = extractFlagValue(persistFlag.rest, '--db');
  const applyFlag = extractFlagValue(dbFlag.rest, '--apply');
  const outFlag = extractFlagValue(applyFlag.rest, '--out');
  const args = outFlag.rest;
  const command = args[0];

  if (!command || command === '-h' || command === '--help') {
    printUsage();
    process.exit(0);
  }

  // Command: ingest <manifestPath> --out <file.rl>
  if (command === 'ingest') {
    const manifestPath = args[1];
    const outDbPath = outFlag.value || args[2];
    if (!manifestPath || !outDbPath) {
      console.error('Error: Usage: meridian-cli ingest <manifestPath> --out <file.rl>');
      process.exit(1);
    }
    const file = readSafeManifestFile(manifestPath);
    const parsedRes = parseProjectManifest(file.rawText, file.fileName, { maxPackages: 50000 });
    if (parsedRes.error || !parsedRes.graph) {
      console.error(`Parse error: ${parsedRes.error || 'Could not parse manifest'}`);
      process.exit(1);
    }
    const resolvedOut = path.resolve(outDbPath);
    for (const suffix of ['', '.wal', '.lock']) {
      if (fs.existsSync(`${resolvedOut}${suffix}`)) {
        fs.rmSync(`${resolvedOut}${suffix}`, { force: true });
      }
    }
    const session = openNativeRelateStore(resolvedOut);
    let ingestStats: { nodesCreated: number; edgesCreated: number; elapsedMs: number };
    let audit: ReturnType<typeof runProjectRiskAudit>;
    let vectorSeed: { vectorIndexCreated: boolean; seededCount: number };
    try {
      ensureDependencyIndexesNative(session.conn);
      ingestStats = ingestGraphBatchNative(session.conn, parsedRes.graph);
      vectorSeed = seedSafeAlternativesNative(session.conn);
      audit = runProjectRiskAudit(session.executor);
      session.checkpoint();
    } finally {
      session.close();
    }
    const receipt = await generateComplianceReceipt({
      projectName: parsedRes.graph.projectName,
      formatLabel: parsedRes.graph.formatLabel,
      rawManifestText: file.rawText,
      report: audit,
    });
    appendAuditSnapshotToRl(resolvedOut, {
      receipt,
      report: audit,
      projectName: parsedRes.graph.projectName,
      formatLabel: parsedRes.graph.formatLabel,
    });
    const sizeKb = Number((fs.statSync(resolvedOut).size / 1024).toFixed(1));
    const summary = {
      dbPath: resolvedOut,
      sizeKb,
      projectName: parsedRes.graph.projectName,
      format: parsedRes.graph.formatLabel,
      nodesCreated: ingestStats.nodesCreated,
      edgesCreated: ingestStats.edgesCreated,
      vectorAlternativesSeeded: vectorSeed.seededCount,
      vectorIndexCreated: vectorSeed.vectorIndexCreated,
      strictLicenses: audit.strictLicenseCount,
      reviewLicenses: audit.reviewLicenseCount,
      circularLoops: audit.circularLoopCount,
      receiptId: receipt.receiptId,
      elapsedMs: ingestStats.elapsedMs,
    };
    if (jsonMode) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(`\n✓ Compiled native Relate .rl store: ${resolvedOut} (${sizeKb} KB)`);
      console.log(
        `  Project: ${summary.projectName} (${summary.format}) | ${summary.nodesCreated} nodes, ${summary.edgesCreated} edges, ${summary.vectorAlternativesSeeded} vector alternatives`
      );
      console.log(
        `  Audit: ${summary.strictLicenses} strict, ${summary.reviewLicenses} review, ${summary.circularLoops} loops | Receipt: ${summary.receiptId}`
      );
      console.log(
        `  Inspect with: relate -d ${outDbPath} --read-only "MATCH (n:Library) RETURN n.licenseRisk, count(n)"`
      );
    }
    process.exit(0);
  }

  // Command: query-rl --db <file.rl> "<CYPHER>"
  if (command === 'query-rl') {
    const dbPath = dbFlag.value || args[1];
    const cypher = dbFlag.value ? args[1] : args[2];
    if (!dbPath || !cypher) {
      console.error('Error: Provide --db <file.rl> and a Cypher 25 query string.');
      process.exit(1);
    }
    const res = queryRlDatabase(dbPath, cypher, null, true);
    if (res.error) {
      console.error(`Cypher error: ${res.error}`);
      process.exit(1);
    }
    if (jsonMode) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`\nMeridian Native Relate .rl Query — ${path.basename(res.dbPath)} (${res.elapsedMs} ms)`);
      if (res.planOperators.length > 0) {
        console.log(`Query plan: ${res.planOperators.join(' -> ')}`);
      }
      console.log(`Rows (${res.rows.length}):`);
      console.log(JSON.stringify(res.rows.slice(0, 50), null, 2));
    }
    process.exit(0);
  }

  // Command: verify-receipt <manifestPath> <receiptJsonPath>
  if (command === 'verify-receipt') {
    const manifestPath = args[1];
    const receiptPath = args[2];
    if (!manifestPath || !receiptPath) {
      console.error('Error: Provide <manifestPath> and <receiptJsonPath>.');
      process.exit(1);
    }
    const file = readSafeManifestFile(manifestPath);
    const receiptRaw = JSON.parse(fs.readFileSync(path.resolve(receiptPath), 'utf8')) as
      | ComplianceAuditReceipt
      | { complianceReceipt?: ComplianceAuditReceipt };
    const receipt =
      'receiptId' in receiptRaw ? receiptRaw : receiptRaw.complianceReceipt;
    if (!receipt || !receipt.manifestSha256 || !receipt.verdictSha256) {
      console.error('Error: Provided JSON file does not contain a valid Meridian ComplianceAuditReceipt.');
      process.exit(1);
    }
    const verification = await verifyComplianceReceipt(file.rawText, receipt);
    if (jsonMode) {
      console.log(JSON.stringify({ receiptId: receipt.receiptId, ...verification }, null, 2));
    } else {
      console.log(`\nMeridian Compliance Receipt Verification — ${verification.valid ? 'VERIFIED' : 'TAMPERED'}`);
      console.log(verification.reason);
    }
    process.exit(verification.valid ? 0 : 2);
  }

  // Command: diff <oldManifest> <newManifest>
  if (command === 'diff') {
    const oldPath = args[1];
    const newPath = args[2];
    if (!oldPath || !newPath) {
      console.error('Error: Provide <oldManifest> and <newManifest> paths to compare.');
      process.exit(1);
    }
    const oldFile = readSafeManifestFile(oldPath);
    const newFile = readSafeManifestFile(newPath);

    const diff = await diffProjectManifests({
      beforeRaw: oldFile.rawText,
      beforeFileName: oldFile.fileName,
      afterRaw: newFile.rawText,
      afterFileName: newFile.fileName,
      auditGraph: (graph) => {
        const session = openNativeRelateStore(':memory:');
        try {
          ingestGraphBatchNative(session.conn, graph);
          return runProjectRiskAudit(session.executor);
        } finally {
          session.close();
        }
      },
    });

    if (jsonMode) {
      console.log(JSON.stringify(diff, null, 2));
    } else {
      console.log(`\nMeridian Relate Release-to-Release Diff — ${diff.verdict} (${diff.elapsedMs} ms)`);
      console.log(`Headline: ${diff.plainEnglishHeadline}`);
      console.log(diff.plainEnglishVerdict);
      console.log(
        `Before (${diff.before.projectName}): ${diff.before.totalLibraries} libs | ${diff.before.strictLicenseCount} strict | ${diff.before.circularLoopCount} loops`
      );
      console.log(
        `After  (${diff.after.projectName}): ${diff.after.totalLibraries} libs | ${diff.after.strictLicenseCount} strict | ${diff.after.circularLoopCount} loops`
      );
      for (const trap of diff.newStrictTraps) {
        console.log(`  [NEW STRICT] ${trap.title}`);
        if (trap.pathNames.length > 1) {
          console.log(`    Chain: ${trap.pathNames.join(' -> ')}`);
        }
        if (trap.recommendedCutPoint) {
          console.log(`    Cleanest cut-point: ${trap.recommendedCutPoint}`);
        }
      }
    }
    process.exit(diff.verdict === 'REGRESSION' && diff.newStrictTraps.length > 0 ? 2 : 0);
  }

  const manifestPath = args[1];
  if (!manifestPath) {
    console.error('Error: Please provide a path to a project lockfile or manifest.');
    printUsage();
    process.exit(1);
  }

  const file = readSafeManifestFile(manifestPath);
  const ctx = loadManifestIntoNativeRelate(file.rawText, file.fileName, {
    maxPackages: 50000,
  });

  try {
    if (command === 'scan') {
      const audit = runProjectRiskAudit(ctx.executor);
      const receipt = await generateComplianceReceipt({
        projectName: ctx.parsed.projectName,
        formatLabel: ctx.parsed.formatLabel,
        rawManifestText: ctx.rawText,
        report: audit,
      });

      let persisted: { snapshotId: string; findingsRecorded: number; dbPath: string } | null = null;
      if (persistFlag.value) {
        persisted = appendAuditSnapshotToRl(persistFlag.value, {
          receipt,
          report: audit,
          projectName: ctx.parsed.projectName,
          formatLabel: ctx.parsed.formatLabel,
        });
      }

      if (jsonMode) {
        console.log(
          JSON.stringify(
            {
              projectName: ctx.parsed.projectName,
              format: ctx.parsed.formatLabel,
              engine: 'Relate by Neo4j (@relate/relate native)',
              ingestMs: ctx.ingestMs,
              complianceReceipt: receipt,
              persistedStore: persisted,
              headline: audit.plainEnglishHeadline,
              strictLicenses: audit.strictLicenseCount,
              reviewLicenses: audit.reviewLicenseCount,
              duplicateGroups: audit.duplicateGroupCount,
              circularLoops: audit.circularLoopCount,
              topBlastRadius: audit.topBlastRadiusCount,
              findings: audit.findings.map((f) => ({
                severity: f.severity,
                category: f.category,
                title: f.title,
                path: f.pathNames,
                recommendedCutPoint: f.recommendedCutPoint ?? null,
              })),
            },
            null,
            2
          )
        );
      } else {
        console.log(`\nMeridian Native Relate Audit — ${ctx.parsed.projectName} (${ctx.parsed.formatLabel})`);
        console.log(`Headline: ${audit.plainEnglishHeadline}`);
        console.log(
          `Libraries: ${audit.totalLibraries} | Strict: ${audit.strictLicenseCount} | Review: ${audit.reviewLicenseCount} | Duplicates: ${audit.duplicateGroupCount} | Loops: ${audit.circularLoopCount}`
        );
        console.log(
          `Compliance Receipt: ${receipt.receiptId} (SHA-256: ${receipt.verdictSha256.slice(0, 16)}...)`
        );
        if (persisted) {
          console.log(
            `Persisted AuditSnapshot to native Relate store: ${persisted.dbPath} (${persisted.findingsRecorded} findings)`
          );
        }
        console.log('');
        for (const f of audit.findings) {
          console.log(`[${f.severity.toUpperCase()}] ${f.title}`);
          console.log(`  ${f.plainEnglishSummary}`);
          if (f.pathNames.length > 1) {
            console.log(`  Chain: ${f.pathNames.join(' -> ')}`);
          }
          if (f.recommendedCutPoint) {
            console.log(
              `  Cleanest cut-point: ${f.recommendedCutPoint.name} (${f.recommendedCutPoint.plainEnglishTip})`
            );
          }
        }
      }
      ctx.close();
      process.exit(audit.strictLicenseCount > 0 ? 2 : 0);
    }

    if (command === 'gate') {
      const pkgName = args[2];
      const license = args[3];
      if (!pkgName) {
        console.error('Error: Provide a candidate package name (e.g. gate lock.json my-pkg GPL-3.0).');
        ctx.close();
        process.exit(1);
      }
      const result = evaluatePreInstallGate(ctx.executor, {
        packageName: pkgName,
        license,
      });
      if (jsonMode) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`\nMeridian Relate ACID Pre-Install Gate — ${result.verdict}`);
        console.log(result.summary);
        if (result.proofChain.length > 0) {
          console.log(`Proof chain: ${result.proofChain.join(' -> ')}`);
        }
        console.log(`Recommendation: ${result.recommendation}`);
        console.log(
          `ACID rollback verified: ${result.rolledBackCleanly ? 'YES' : 'NO'} (${result.nodesBefore} -> ${result.nodesAfterRollback} nodes in ${result.elapsedMs} ms)`
        );
      }
      ctx.close();
      process.exit(result.verdict === 'BLOCK' ? 2 : result.verdict === 'REVIEW' ? 1 : 0);
    }

    if (command === 'cut') {
      const targetLib = args[2];
      if (!targetLib) {
        console.error('Error: Provide a target library name to simulate removing.');
        ctx.close();
        process.exit(1);
      }
      const sim = simulateCutPointRemoval(ctx.executor, targetLib);
      if (jsonMode) {
        console.log(JSON.stringify(sim, null, 2));
      } else {
        console.log(`\nMeridian Relate ACID Cut-Point Simulation — ${sim.targetName}`);
        console.log(sim.summary);
        if (sim.disconnectedLibraries.length > 0) {
          console.log(`Disconnected downstream libraries: ${sim.disconnectedLibraries.join(', ')}`);
        }
      }
      ctx.close();
      process.exit(sim.error ? 1 : 0);
    }

    if (command === 'swap') {
      const targetLib = args[2];
      if (!targetLib) {
        console.error('Error: Provide a target library name to prove a compliant swap.');
        ctx.close();
        process.exit(1);
      }
      const proof = proveCompliantSwap(ctx.executor, {
        targetLibrary: targetLib,
        ecosystem: detectEcosystemFromFormat(ctx.parsed.formatLabel),
      });

      let appliedFilePath: string | null = null;
      if (applyFlag.value !== null && proof.chosenAlternative) {
        const cutSim = simulateCutPointRemoval(ctx.executor, targetLib);
        const additionalRemovals = cutSim.disconnectedLibraries.map((name) => ({
          baseName: name.split(/\s+/)[0] || name,
          displayName: name,
        }));
        const swapped = buildSwappedManifestExport({
          source: {
            fileName: ctx.fileName,
            rawText: ctx.rawText,
            format: ctx.parsed.format,
            formatLabel: ctx.parsed.formatLabel,
            initialNodes: ctx.parsed.nodes,
          },
          targetBaseName: targetLib,
          replacement: {
            name: proof.chosenAlternative.name,
            version: proof.chosenAlternative.version,
            license: proof.chosenAlternative.license,
          },
          additionalRemovals,
          survivingNodes: ctx.nodes,
          fallbackProjectName: ctx.parsed.projectName,
        });
        appliedFilePath = applyFlag.value
          ? path.resolve(applyFlag.value)
          : path.resolve(path.dirname(file.resolvedPath), swapped.fileName);
        fs.writeFileSync(appliedFilePath, swapped.content, 'utf8');
      }

      if (jsonMode) {
        console.log(JSON.stringify({ ...proof, appliedFilePath }, null, 2));
      } else {
        console.log(`\nMeridian Relate Hybrid Vector + ACID Swap Proof — ${proof.targetLibrary}`);
        console.log(proof.plainEnglishVerdict);
        console.log('Top Vector-Matched Permissive Alternatives:');
        for (const alt of proof.topAlternatives) {
          console.log(
            `  - ${alt.name} ${alt.version} (${alt.license}) · ${alt.matchPercent}% cosine match — ${alt.summary}`
          );
        }
        if (appliedFilePath) {
          console.log(`\n✓ Applied proven swap and wrote clean manifest to: ${appliedFilePath}`);
        }
      }
      ctx.close();
      process.exit(proof.provenSafe ? 0 : 1);
    }

    if (command === 'clean') {
      const plan = planRiskCleanup(ctx.executor, ctx.nodes);
      const removeSet = new Set(plan.nodeIdsToRemove);
      const surviving = ctx.nodes.filter((n) => !removeSet.has(n.internalId));
      const exported = buildCleanedManifestExport(
        {
          fileName: ctx.fileName,
          rawText: ctx.rawText,
          format: ctx.parsed.format,
          formatLabel: ctx.parsed.formatLabel,
          initialNodes: ctx.parsed.nodes,
        },
        surviving,
        undefined,
        ctx.parsed.projectName
      );
      const outPath = args[2]
        ? path.resolve(args[2])
        : path.resolve(path.dirname(file.resolvedPath), exported.fileName);
      fs.writeFileSync(outPath, exported.content, 'utf8');
      console.log(
        `Wrote clean starting draft to ${outPath} (removed ${exported.removedCount} risky libraries, kept ${exported.keptCount} safe libraries).`
      );
      ctx.close();
      process.exit(0);
    }

    console.error(`Unknown command: ${command}`);
    printUsage();
    ctx.close();
    process.exit(1);
  } finally {
    ctx.close();
  }
}

main().catch((err: unknown) => {
  console.error('Meridian CLI error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
