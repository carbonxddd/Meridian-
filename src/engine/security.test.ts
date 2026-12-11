import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { buildRelateImportScript, parseProjectManifest } from './dependencyParser';
import { exportGraphToCypher, extractMatchedEntitiesFromRows } from './graphModel';
import { buildCleanedManifestExport, buildCleanFileName } from './manifestCleaner';
import { runProjectRiskAudit, type AuditExecutor } from './riskAudit';
import type { GraphSnapshot, JsonValue, RelateQueryResult } from './types';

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

test('Security: exportGraphToCypher blocks Cypher comment-breakout injection via newlines in project title', async () => {
  await ensureNodeRelateWasm();
  const snapshot: GraphSnapshot = {
    nodes: [
      {
        internalId: 1,
        uid: 'n-1',
        labels: ['YourApp', 'ProjectRoot'],
        primaryLabel: 'YourApp',
        name: 'SafeApp',
        properties: { id: 'root', name: 'SafeApp', isRoot: true },
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
      },
    ],
    edges: [],
  };

  const hostileTitle =
    'SafeApp\nCREATE (pwned:StrictLicense {id:"pwn", name:"INJECTED_NODE"})\r\nCREATE (pwned2:StrictLicense {name:"INJECTED_2"})';

  const cypher = exportGraphToCypher(snapshot, hostileTitle);

  // Title line must stay strictly inside a single comment line
  const scenarioLines = cypher.split('\n').filter((line) => line.startsWith('// Scenario:'));
  assert.equal(scenarioLines.length, 1);
  assert.ok(!cypher.includes('\nCREATE (pwned'), 'Injected CREATE statement must not break out of comment');

  // Re-running the exported Cypher script in a fresh RelateDb must create ONLY the 1 legitimate node
  const db = new RelateDb();
  const envelopes = db.executeScript(cypher, null);
  for (const wire of envelopes) {
    assert.equal(parseEnvelope(wire).error, null);
  }

  const countEnv = parseEnvelope(db.execute('MATCH (n) RETURN count(n) AS total', null, { readOnly: true }));
  assert.equal(countEnv.error, null);
  assert.equal(countEnv.rows[0].total, 1);

  const injectedEnv = parseEnvelope(
    db.execute('MATCH (n) WHERE n.name CONTAINS "INJECTED" RETURN count(n) AS c', null, { readOnly: true })
  );
  assert.equal(injectedEnv.rows[0].c, 0);
});

test('Security: Cypher injection payloads inside package names, versions, and licenses stay inert inside Relate', async () => {
  await ensureNodeRelateWasm();
  const hostileLockfile = JSON.stringify({
    name: 'app"}) CREATE (evil:StrictLicense {name:"PWNED"}) //',
    lockfileVersion: 3,
    packages: {
      '': {
        name: 'app"}) CREATE (evil:StrictLicense {name:"PWNED"}) //',
        version: '1.0.0',
        dependencies: {
          'pkg-quote': '1.0.0',
          'pkg-semi': '2.0.0',
        },
      },
      'node_modules/pkg-quote': {
        version: '1.0.0"}); DETACH DELETE n; //',
        license: 'MIT"}) CREATE (x:StrictLicense {name:"INJECTED"}) //',
      },
      'node_modules/pkg-semi': {
        version: '2.0.0',
        license: 'GPL-3.0-only',
      },
    },
  });

  const parsed = parseProjectManifest(hostileLockfile, 'package-lock.json');
  assert.equal(parsed.error, null);
  assert.ok(parsed.graph);

  const script = buildRelateImportScript(parsed.graph);
  const db = new RelateDb();
  const envelopes = db.executeScript(script, null);
  for (const wire of envelopes) {
    assert.equal(parseEnvelope(wire).error, null);
  }

  const countEnv = parseEnvelope(db.execute('MATCH (n) RETURN count(n) AS total', null, { readOnly: true }));
  assert.equal(countEnv.rows[0].total, parsed.graph.nodes.length);

  const pwnEnv = parseEnvelope(
    db.execute('MATCH (n) WHERE n.name = "PWNED" OR n.name = "INJECTED" RETURN count(n) AS c', null, {
      readOnly: true,
    })
  );
  assert.equal(pwnEnv.rows[0].c, 0);
});

test('Security: Prototype pollution keys (__proto__, constructor, prototype) are stripped during parsing and clean export', () => {
  const maliciousJson = `{
    "name": "proto-test-app",
    "lockfileVersion": 3,
    "__proto__": { "polluted": true, "isAdmin": true },
    "constructor": { "prototype": { "pollutedCtor": true } },
    "packages": {
      "": {
        "name": "proto-test-app",
        "version": "1.0.0",
        "dependencies": {
          "safe-lib": "1.0.0",
          "gpl-lib": "2.0.0"
        },
        "__proto__": { "pollutedInner": true }
      },
      "node_modules/safe-lib": {
        "version": "1.0.0",
        "license": "MIT"
      },
      "node_modules/gpl-lib": {
        "version": "2.0.0",
        "license": "GPL-3.0-only"
      }
    }
  }`;

  const parsed = parseProjectManifest(maliciousJson, 'package-lock.json');
  assert.equal(parsed.error, null);
  assert.ok(parsed.graph);

  // Verify Object.prototype was not polluted
  const probe: Record<string, unknown> = {};
  assert.equal(probe.polluted, undefined);
  assert.equal(probe.isAdmin, undefined);
  assert.equal(probe.pollutedCtor, undefined);
  assert.equal(probe.pollutedInner, undefined);

  // Verify clean export strips __proto__/constructor/prototype AND removes gpl-lib while preserving safe-lib
  const exported = buildCleanedManifestExport(
    {
      fileName: 'package-lock.json',
      rawText: maliciousJson,
      format: parsed.graph.format,
      formatLabel: parsed.graph.formatLabel,
      initialNodes: parsed.graph.nodes,
    },
    [],
    [{ baseName: 'gpl-lib', version: '2.0.0', displayName: 'gpl-lib 2.0.0' }],
    'proto-test-app'
  );

  assert.ok(!exported.content.includes('"__proto__"'), 'Exported JSON must not retain __proto__ keys');
  assert.ok(!exported.content.includes('"constructor"'), 'Exported JSON must not retain constructor keys');
  assert.ok(exported.content.includes('safe-lib'), 'Safe library must remain in clean export');
  assert.ok(!exported.content.includes('gpl-lib'), 'Removed risky library must be pruned from clean export');
});

test('Security: Oversized manifest (> 15 MB) is rejected cleanly without crashing', () => {
  const oversized = 'a'.repeat(15 * 1024 * 1024 + 64);
  const result = parseProjectManifest(oversized, 'package-lock.json');
  assert.equal(result.graph, null);
  assert.ok(result.error && result.error.toLowerCase().includes('15 mb'));
});

test('Security: buildCleanFileName neutralizes path traversal, Windows paths, control chars, and extreme lengths', () => {
  assert.equal(buildCleanFileName('../../etc/passwd.json'), 'passwd-clean.json');
  assert.equal(buildCleanFileName('..\\..\\Windows\\System32\\evil.lock'), 'evil-clean.lock');
  assert.equal(buildCleanFileName('/abs/path/..//package-lock.json'), 'package-lock-clean.json');
  assert.equal(buildCleanFileName('bad\r\nname<script>.json'), 'bad--name-script--clean.json');
  assert.equal(buildCleanFileName('   '), 'project-lock-clean.json');

  const longName = `${'a'.repeat(250)}.json`;
  const cleanedLong = buildCleanFileName(longName);
  assert.ok(cleanedLong.length <= 130, `Expected bounded filename length, got ${cleanedLong.length}`);
  assert.ok(!cleanedLong.includes('..'));
  assert.ok(!cleanedLong.includes('/'));
  assert.ok(!cleanedLong.includes('\\'));
});

test('Security: XSS payloads in package names and licenses remain inert literal strings across audit and export', async () => {
  await ensureNodeRelateWasm();
  const xssLockfile = JSON.stringify({
    name: '<img src=x onerror="window.__xss=1">',
    lockfileVersion: 3,
    packages: {
      '': {
        name: '<img src=x onerror="window.__xss=1">',
        version: '1.0.0',
        dependencies: {
          'safe-pkg': '1.0.0',
          'risky-xss-pkg': '3.0.0',
        },
      },
      'node_modules/safe-pkg': {
        version: '1.0.0',
        license: 'MIT',
      },
      'node_modules/risky-xss-pkg': {
        version: '3.0.0',
        license: 'AGPL-3.0-only',
      },
    },
  });

  const parsed = parseProjectManifest(xssLockfile, 'package-lock.json');
  assert.equal(parsed.error, null);
  assert.ok(parsed.graph);

  const db = new RelateDb();
  const envelopes = db.executeScript(buildRelateImportScript(parsed.graph), null);
  for (const wire of envelopes) {
    assert.equal(parseEnvelope(wire).error, null);
  }

  const audit = runProjectRiskAudit(makeExecutor(db));
  assert.equal(audit.strictLicenseCount, 1);
  const trap = audit.findings.find((f) => f.category === 'license-trap');
  assert.ok(trap);
  assert.ok(trap.pathNames.includes('risky-xss-pkg 3.0.0'));
});
