import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { extractMatchedEntitiesFromRows } from './graphModel';
import { buildRelateImportScript, parseProjectManifest } from './dependencyParser';
import {
  answerLocalProjectQuestion,
  runProjectRiskAudit,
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
        elapsedMs: 0,
        parseMs: 0,
        planMs: 0,
        executeMs: 0,
        planCache: 'miss',
        error: typeof env.error === 'string' ? env.error : null,
        matchedNodeIds: matched.nodeIds,
        matchedEdgeIds: matched.edgeIds,
        hopOrder: matched.hopOrder,
      };
    },
  };
}

test('Relate Cypher 25 risk audit catches 3-layer strict license traps, duplicate versions, weak spots, and supports ACID Safe Test rollback', async () => {
  await ensureNodeRelateWasm();
  const db = new RelateDb();

  const sampleLock = JSON.stringify({
    name: 'aurora-app',
    version: '1.0.0',
    lockfileVersion: 3,
    packages: {
      '': {
        name: 'aurora-app',
        version: '1.0.0',
        license: 'MIT',
        dependencies: {
          'billing-kit': '^1.0.0',
          'analytics-kit': '^1.0.0',
        },
      },
      'node_modules/billing-kit': {
        version: '1.0.0',
        license: 'MIT',
        dependencies: {
          'report-tool': '^2.0.0',
          'shared-http': '^1.0.0',
          lodash: '^4.17.21',
        },
      },
      'node_modules/analytics-kit': {
        version: '1.0.0',
        license: 'MIT',
        dependencies: {
          'shared-http': '^1.0.0',
          lodash: '^3.10.1',
        },
      },
      'node_modules/report-tool': {
        version: '2.0.0',
        license: 'Apache-2.0',
        dependencies: {
          'pdf-engine': '^0.5.0',
          'shared-http': '^1.0.0',
        },
      },
      'node_modules/pdf-engine': {
        version: '0.5.0',
        license: 'GPL-3.0-only',
      },
      'node_modules/shared-http': {
        version: '1.0.0',
        license: 'MIT',
      },
      'node_modules/lodash': {
        version: '4.17.21',
        license: 'MIT',
      },
      'node_modules/analytics-kit/node_modules/lodash': {
        version: '3.10.1',
        license: 'MIT',
      },
    },
  });

  const { graph, error } = parseProjectManifest(sampleLock, 'package-lock.json');
  assert.equal(error, null);
  assert.ok(graph);

  const importScript = buildRelateImportScript(graph);
  db.begin();
  const envelopes = db.executeScript(importScript, null);
  for (const wire of envelopes) {
    assert.equal(parseEnvelope(wire).error, null);
  }
  db.commit();

  const executor = makeExecutor(db);
  const report = runProjectRiskAudit(executor);

  // 1. Caught 3-layer hidden strict GPL-3.0 license trap
  assert.equal(report.strictLicenseCount, 1);
  const licenseFinding = report.findings.find((f) => f.category === 'license-trap');
  assert.ok(licenseFinding);
  assert.ok(licenseFinding.pathNames.includes('pdf-engine 0.5.0'));
  assert.ok(licenseFinding.highlightedNodeIds.length >= 4);

  // 2. Caught duplicate lodash versions (4.17.21 and 3.10.1)
  assert.equal(report.duplicateGroupCount, 1);
  const dupFinding = report.findings.find((f) => f.category === 'duplicate-version');
  assert.ok(dupFinding);
  assert.ok(dupFinding.title.includes('lodash'));

  // 3. Caught blast-radius weak spot (shared-http relied on by multiple upstream parts)
  assert.ok(report.topBlastRadiusCount >= 3);

  // 4. Local plain-English Q&A answers license question cleanly
  const localAns = answerLocalProjectQuestion(
    'Are there any strict licenses hidden in my project?',
    report,
    executor
  );
  assert.equal(localAns.handledLocally, true);
  assert.ok(localAns.answer.includes('pdf-engine'));

  // 5. ACID Safe Test: remove pdf-engine inside a transaction, verify strictLicenseCount drops to 0, then Rollback!
  db.begin();
  const delRes = executor.execute(
    'MATCH (n {baseName: "pdf-engine"}) DETACH DELETE n',
    null
  );
  assert.equal(delRes.error, null);

  const duringTest = runProjectRiskAudit(executor);
  assert.equal(duringTest.strictLicenseCount, 0);

  db.rollback();

  const afterUndo = runProjectRiskAudit(executor);
  assert.equal(afterUndo.strictLicenseCount, 1);
  assert.equal(afterUndo.duplicateGroupCount, 1);
});
