import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import {
  REALISTIC_SAMPLE_LOCKFILE,
  buildRelateImportScript,
  parseProjectManifest,
} from './dependencyParser';
import { extractMatchedEntitiesFromRows } from './graphModel';
import {
  answerLocalProjectQuestion,
  generatePlainEnglishAuditReport,
  runProjectRiskAudit,
  traceLibraryFromApp,
  type AuditExecutor,
} from './riskAudit';
import type { JsonValue, RelateQueryResult } from './types';

let wasmReady = false;

async function ensureNodeRelateWasm() {
  if (wasmReady) return;
  const wasmPath = path.resolve(
    process.cwd(),
    'node_modules/@relate/relate-wasm/relate_bg.wasm'
  );
  const wasmBytes = fs.readFileSync(wasmPath);
  await init({ module_or_path: wasmBytes });
  wasmReady = true;
}

function makeExecutor(db: RelateDb): AuditExecutor {
  return {
    execute(query, params, options): RelateQueryResult {
      const wire = db.execute(
        query,
        params ? JSON.stringify(params) : null,
        options?.readOnly ? { readOnly: true } : null
      );
      const env = parseEnvelope(wire) as Record<string, unknown>;
      const rows = (Array.isArray(env.rows) ? env.rows : []) as Array<Record<string, JsonValue>>;
      const matched = extractMatchedEntitiesFromRows(rows);
      return {
        query,
        columns: Array.isArray(env.columns) ? (env.columns as string[]) : [],
        columnTypes: [],
        rows,
        stats: {},
        elapsedMs: 1,
        parseMs: 0,
        planMs: 0,
        executeMs: 1,
        planCache: 'miss',
        error: typeof env.error === 'string' ? env.error : null,
        matchedNodeIds: matched.nodeIds,
        matchedEdgeIds: matched.edgeIds,
        hopOrder: matched.hopOrder,
      };
    },
  };
}

test('Pass 1-3 & 6-9: Realistic 14-library storefront runs all 4 Relate checks, cut-point analysis, Trace From App, Safe Test rollback, Q&A, and clean plain-English report', async () => {
  await ensureNodeRelateWasm();

  const { graph, error } = parseProjectManifest(
    REALISTIC_SAMPLE_LOCKFILE,
    'northstar-storefront-package-lock.json'
  );
  assert.equal(error, null);
  assert.ok(graph);
  assert.equal(graph.projectName, 'northstar-storefront');

  const db = new RelateDb();
  const executor = makeExecutor(db);
  db.execute(buildRelateImportScript(graph), null, null);

  const report = runProjectRiskAudit(executor);

  // Pass 1: All 4 real risk types detected simultaneously
  assert.equal(report.strictLicenseCount, 1);
  assert.equal(report.reviewLicenseCount, 1);
  assert.equal(report.duplicateGroupCount, 1);
  assert.equal(report.circularLoopCount, 1);
  assert.equal(report.topBlastRadiusName, 'shared-crypto 4.0.2');
  assert.ok(report.topBlastRadiusCount >= 5);

  // Pass 2: Cut-Point Finder locates cleanest intermediate library along 4-hop chain
  const strictFinding = report.findings.find(
    (f) => f.category === 'license-trap' && f.severity === 'high'
  );
  assert.ok(strictFinding);
  assert.equal(strictFinding.pathNames.length, 5);
  assert.ok(strictFinding.recommendedCutPoint);
  assert.equal(strictFinding.recommendedCutPoint.name, 'document-layout 1.3.2');
  assert.equal(strictFinding.recommendedCutPoint.otherDependents, 0);

  // Pass 3: Plain-English audit report export contains zero raw Cypher code
  const markdown = generatePlainEnglishAuditReport('northstar-storefront', report);
  assert.ok(markdown.includes('# Meridian Project Health & License Audit — northstar-storefront'));
  assert.ok(markdown.includes('legacy-pdf-core 0.9.4'));
  assert.ok(markdown.includes('document-layout 1.3.2'));
  assert.ok(markdown.includes('Duplicate Versions'));
  assert.ok(markdown.includes('Circular Dependency Loops'));
  assert.ok(!/MATCH\s*\(/.test(markdown));
  assert.ok(!/DETACH DELETE/.test(markdown));

  // Pass 6: Trace From My App traces exact 4-hop path from northstar-storefront
  assert.ok(strictFinding.targetNodeId != null);
  const trace = traceLibraryFromApp(executor, strictFinding.targetNodeId, strictFinding.targetName);
  assert.equal(trace.found, true);
  assert.equal(trace.paths[0].length, 5);
  assert.ok(trace.summary.includes('4 layers deep'));

  // Pass 7: Reversible ACID Safe Test cutting the recommended intermediate node + rollback
  const cutId = strictFinding.recommendedCutPoint.nodeId;
  db.begin();
  db.execute('MATCH (n) WHERE id(n) = $cid DETACH DELETE n', JSON.stringify({ cid: cutId }), null);
  const previewReport = runProjectRiskAudit(executor);
  assert.equal(previewReport.strictLicenseCount, 0);
  assert.ok(previewReport.disconnectedCount >= 1);
  db.rollback();

  const restoredReport = runProjectRiskAudit(executor);
  assert.equal(restoredReport.strictLicenseCount, 1);
  assert.equal(restoredReport.totalLibraries, report.totalLibraries);

  // Pass 8: Local Plain-English Q&A answers every risk category cleanly
  const qStrict = answerLocalProjectQuestion('Any hidden strict licenses?', report, executor);
  assert.equal(qStrict.handledLocally, true);
  assert.ok(qStrict.answer.includes('legacy-pdf-core'));

  const qLoop = answerLocalProjectQuestion('Are there any circular loops?', report, executor);
  assert.equal(qLoop.handledLocally, true);
  assert.ok(qLoop.answer.toLowerCase().includes('circular'));

  const qSpecific = answerLocalProjectQuestion('How is shared-crypto used?', report, executor);
  assert.equal(qSpecific.handledLocally, true);
  assert.ok(qSpecific.answer.includes('shared-crypto'));

  // Pass 9: Assert zero Cypher/code leaks into user-facing plain-English sentences
  assert.ok(!/MATCH\s*\(|RETURN\s+|DETACH\s+DELETE/.test(report.plainEnglishHeadline));
  assert.ok(!/MATCH\s*\(|RETURN\s+|DETACH\s+DELETE/.test(report.plainEnglishVerdict));
  for (const f of report.findings) {
    assert.ok(!/MATCH\s*\(|RETURN\s+|DETACH\s+DELETE/.test(f.title));
    assert.ok(!/MATCH\s*\(|RETURN\s+|DETACH\s+DELETE/.test(f.plainEnglishSummary));
    assert.ok(!/MATCH\s*\(|RETURN\s+|DETACH\s+DELETE/.test(f.whyItMatters));
  }
});

test('Pass 4: Scale stress test parses 364-package lockfile rapidly while preserving buried strict license chain', () => {
  const packages: Record<string, Record<string, unknown>> = {
    '': {
      name: 'enterprise-monorepo',
      version: '5.0.0',
      license: 'MIT',
      dependencies: {
        'core-router': '^1.0.0',
      },
    },
    'node_modules/core-router': {
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'export-bridge': '^1.0.0' },
    },
    'node_modules/export-bridge': {
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'hidden-agpl-tool': '^0.4.0' },
    },
    'node_modules/hidden-agpl-tool': {
      version: '0.4.0',
      license: 'AGPL-3.0-only',
    },
  };

  for (let i = 0; i < 360; i += 1) {
    const name = `util-pkg-${i}`;
    (packages[''].dependencies as Record<string, string>)[name] = '^1.0.0';
    packages[`node_modules/${name}`] = {
      version: '1.0.0',
      license: 'MIT',
    };
  }

  const started = performance.now();
  const { graph, error } = parseProjectManifest(
    JSON.stringify({ name: 'enterprise-monorepo', version: '5.0.0', lockfileVersion: 3, packages }),
    'package-lock.json'
  );
  const elapsedMs = performance.now() - started;

  assert.equal(error, null);
  assert.ok(graph);
  assert.equal(graph.wasTrimmed, true);
  assert.ok(elapsedMs < 350, `Expected <350ms, got ${elapsedMs}ms`);
  assert.ok(graph.nodes.some((n) => n.baseName === 'hidden-agpl-tool'));
  assert.ok(graph.nodes.some((n) => n.baseName === 'export-bridge'));
  assert.ok(graph.nodes.some((n) => n.baseName === 'core-router'));
});

test('Pass 5: Native yarn.lock and pnpm-lock.yaml parsers extract multi-hop dependencies cleanly', () => {
  const yarnText = `
# yarn lockfile v1

"checkout-ui@^1.0.0":
  version "1.2.0"
  dependencies:
    "price-math" "^2.0.0"

"price-math@^2.0.0":
  version "2.1.4"
`;
  const yarnRes = parseProjectManifest(yarnText, 'yarn.lock');
  assert.equal(yarnRes.error, null);
  assert.equal(yarnRes.graph?.format, 'yarn-lock');
  assert.equal(yarnRes.graph?.totalDiscoveredPackages, 2);
  assert.ok((yarnRes.graph?.edges.length ?? 0) >= 2);

  const pnpmText = `
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      checkout-ui:
        specifier: ^1.0.0
        version: 1.2.0
packages:
  checkout-ui@1.2.0:
    dependencies:
      price-math: 2.1.4
  price-math@2.1.4: {}
`;
  const pnpmRes = parseProjectManifest(pnpmText, 'pnpm-lock.yaml');
  assert.equal(pnpmRes.error, null);
  assert.equal(pnpmRes.graph?.format, 'pnpm-lock');
  assert.equal(pnpmRes.graph?.totalDiscoveredPackages, 2);
  assert.ok((pnpmRes.graph?.edges.length ?? 0) >= 2);
});

test('Pass 10: Real repository package.json parses and completes a full Relate WASM audit cleanly', async () => {
  await ensureNodeRelateWasm();
  const pkgPath = path.resolve(process.cwd(), 'package.json');
  const rawPkg = fs.readFileSync(pkgPath, 'utf8');
  const { graph, error } = parseProjectManifest(rawPkg, 'package.json');
  assert.equal(error, null);
  assert.ok(graph);
  assert.ok(graph.nodes.length >= 5);

  const db = new RelateDb();
  const executor = makeExecutor(db);
  db.execute(buildRelateImportScript(graph), null, null);
  const report = runProjectRiskAudit(executor);
  assert.ok(report.totalLibraries >= 4);
  assert.ok(report.plainEnglishHeadline.length > 5);
});
