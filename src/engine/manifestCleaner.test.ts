import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import {
  buildRelateImportScript,
  parseProjectManifest,
  REALISTIC_SAMPLE_LOCKFILE,
} from './dependencyParser';
import { extractMatchedEntitiesFromRows } from './graphModel';
import {
  buildCleanedManifestExport,
  buildCleanFileName,
  planRiskCleanup,
} from './manifestCleaner';
import { runProjectRiskAudit, type AuditExecutor } from './riskAudit';
import type { GraphNode, JsonValue, RelateQueryResult } from './types';

let wasmReady = false;
async function ensureWasm() {
  if (wasmReady) return;
  const wasmPath = path.resolve(
    process.cwd(),
    'node_modules/@relate/relate-wasm/relate_bg.wasm'
  );
  await init({ module_or_path: fs.readFileSync(wasmPath) });
  wasmReady = true;
}

function makeTestExecutor(db: RelateDb): AuditExecutor {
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
        columns: Array.isArray(env.columns) ? env.columns.map(String) : [],
        columnTypes: [],
        rows,
        stats: {},
        elapsedMs: 1,
        parseMs: 0,
        planMs: 0,
        executeMs: 1,
        planCache: 'miss',
        matchedNodeIds: matched.nodeIds,
        matchedEdgeIds: matched.edgeIds,
        hopOrder: matched.hopOrder,
        error: typeof env.error === 'string' ? env.error : null,
      };
    },
  };
}

function readAllNodes(exec: AuditExecutor): GraphNode[] {
  const res = exec.execute('MATCH (n) RETURN n', null, { readOnly: true });
  return res.rows.map((row) => {
    const n = row.n as { id: number; labels: string[]; properties: Record<string, JsonValue> };
    return {
      internalId: n.id,
      uid: String(n.properties.id ?? n.id),
      labels: n.labels,
      primaryLabel: n.labels[0] ?? 'SafeLibrary',
      name: String(n.properties.name ?? 'Library'),
      properties: n.properties,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    };
  });
}

test('buildCleanFileName appends -clean before file extension cleanly', () => {
  assert.equal(buildCleanFileName('sample-test-project-lock.json'), 'sample-test-project-lock-clean.json');
  assert.equal(buildCleanFileName('package-lock.json'), 'package-lock-clean.json');
  assert.equal(buildCleanFileName('requirements.txt'), 'requirements-clean.txt');
  assert.equal(buildCleanFileName('Cargo.lock'), 'Cargo-clean.lock');
  assert.equal(buildCleanFileName('already-clean.json'), 'already-clean.json');
});

test('Relate risk cleanup + package-lock.json export removes all license risks and re-parses cleanly with 0 risks', async () => {
  await ensureWasm();
  const parsed = parseProjectManifest(REALISTIC_SAMPLE_LOCKFILE, 'sample-test-project-lock.json');
  assert.equal(parsed.error, null);
  assert.ok(parsed.graph);

  const db = new RelateDb();
  const exec = makeTestExecutor(db);
  for (const stmt of buildRelateImportScript(parsed.graph).split(';\n')) {
    const s = stmt.trim();
    if (s) db.execute(s, null, null);
  }

  const beforeAudit = runProjectRiskAudit(exec);
  assert.equal(beforeAudit.strictLicenseCount, 1);
  assert.equal(beforeAudit.reviewLicenseCount, 1);

  const allNodes = readAllNodes(exec);
  const cleanup = planRiskCleanup(exec, allNodes);
  assert.equal(cleanup.strictCleared, 1);
  assert.equal(cleanup.reviewCleared, 1);
  assert.ok(cleanup.removedDisplayNames.some((n) => n.includes('legacy-pdf-core')));
  assert.ok(cleanup.removedDisplayNames.some((n) => n.includes('document-layout')));
  assert.ok(cleanup.removedDisplayNames.some((n) => n.includes('codec-wrapper')));

  for (const id of cleanup.nodeIdsToRemove) {
    db.execute('MATCH (n) WHERE id(n) = $id DETACH DELETE n', JSON.stringify({ id }), null);
  }

  const survivingNodes = readAllNodes(exec);
  const exported = buildCleanedManifestExport(
    {
      fileName: 'sample-test-project-lock.json',
      rawText: REALISTIC_SAMPLE_LOCKFILE,
      format: parsed.graph.format,
      formatLabel: parsed.graph.formatLabel,
      initialNodes: parsed.graph.nodes,
    },
    survivingNodes
  );

  assert.equal(exported.fileName, 'sample-test-project-lock-clean.json');
  assert.ok(exported.removedCount >= 3);

  // Verify exported JSON preserves safe metadata & safe packages while dropping risky ones
  const exportedJson = JSON.parse(exported.content);
  assert.equal(exportedJson.name, 'northstar-storefront');
  assert.equal(exportedJson.lockfileVersion, 3);
  assert.ok(exportedJson.packages['node_modules/checkout-kit']);
  assert.ok(exportedJson.packages['node_modules/shared-crypto']);
  assert.ok(exportedJson.packages['node_modules/media-preview']);
  assert.equal(exportedJson.packages['node_modules/media-preview'].dependencies['codec-wrapper'], undefined);
  assert.equal(exportedJson.packages['node_modules/legacy-pdf-core'], undefined);
  assert.equal(exportedJson.packages['node_modules/document-layout'], undefined);
  assert.equal(exportedJson.packages['node_modules/codec-wrapper'], undefined);

  // Re-scan exported file from scratch in a fresh Relate database -> 0 license risks!
  const reparsed = parseProjectManifest(exported.content, exported.fileName);
  assert.equal(reparsed.error, null);
  assert.ok(reparsed.graph);
  const freshDb = new RelateDb();
  const freshExec = makeTestExecutor(freshDb);
  for (const stmt of buildRelateImportScript(reparsed.graph).split(';\n')) {
    const s = stmt.trim();
    if (s) freshDb.execute(s, null, null);
  }
  const afterAudit = runProjectRiskAudit(freshExec);
  assert.equal(afterAudit.strictLicenseCount, 0);
  assert.equal(afterAudit.reviewLicenseCount, 0);
});

test('clean export preserves format for requirements.txt and plain lists', () => {
  const reqTxt = '# Core deps\nfastapi==0.115.0\nlegacy-gpl-tool==1.2.0\npydantic==2.9.0\n';
  const reqParsed = parseProjectManifest(reqTxt, 'requirements.txt');
  assert.ok(reqParsed.graph);
  const reqClean = buildCleanedManifestExport(
    {
      fileName: 'requirements.txt',
      rawText: reqTxt,
      format: 'requirements-txt',
      formatLabel: 'Python requirements.txt',
      initialNodes: reqParsed.graph.nodes,
    },
    [],
    [{ baseName: 'legacy-gpl-tool', version: '1.2.0', displayName: 'legacy-gpl-tool 1.2.0' }]
  );
  assert.equal(reqClean.fileName, 'requirements-clean.txt');
  assert.ok(reqClean.content.includes('# Core deps'));
  assert.ok(reqClean.content.includes('fastapi==0.115.0'));
  assert.ok(!reqClean.content.includes('legacy-gpl-tool'));

  const plainTxt = 'My App -> Checkout (MIT)\nMy App -> Exporter -> RiskyPDF (GPL-3.0)\n';
  const plainParsed = parseProjectManifest(plainTxt, 'project.txt');
  assert.ok(plainParsed.graph);
  const plainClean = buildCleanedManifestExport(
    {
      fileName: 'project.txt',
      rawText: plainTxt,
      format: 'plain-list',
      formatLabel: 'Plain dependency list',
      initialNodes: plainParsed.graph.nodes,
    },
    [],
    [{ baseName: 'RiskyPDF', displayName: 'RiskyPDF' }]
  );
  assert.ok(plainClean.content.includes('Checkout (MIT)'));
  assert.ok(!plainClean.content.includes('RiskyPDF'));
});
