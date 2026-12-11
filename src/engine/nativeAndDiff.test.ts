import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ingestGraphBatchNative,
  openNativeRelateStore,
  queryRlDatabase,
} from './relateNativeStore';
import {
  diffProjectManifests,
  RELEASE_DIFF_SAMPLE_AFTER,
  RELEASE_DIFF_SAMPLE_BEFORE,
} from './releaseDiff';
import { buildSwappedManifestExport } from './manifestCleaner';
import { parseProjectManifest } from './dependencyParser';
import { runProjectRiskAudit } from './riskAudit';

test('Committed native .rl stores open cleanly and support Cypher 25 SHORTEST 1 + NodeIndexSeek', () => {
  // 1. Northstar Storefront store
  const northstar = queryRlDatabase(
    'data/northstar_storefront.rl',
    'MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(risky:Library) WHERE risky.licenseRisk = "strict" RETURN risky.baseName AS name, risky.license AS license, length(p) AS depth',
    null,
    true
  );
  assert.equal(northstar.error, null);
  assert.equal(northstar.rows.length, 1);
  assert.equal(northstar.rows[0].name, 'legacy-pdf-core');
  assert.equal(northstar.rows[0].depth, 4);

  // Check indexed lookup uses NodeIndexSeek on native store
  const indexedSeek = queryRlDatabase(
    'data/northstar_storefront.rl',
    'MATCH (l:Library {licenseRisk: "strict"}) RETURN l.baseName AS name',
    null,
    true
  );
  assert.equal(indexedSeek.error, null);
  assert.equal(indexedSeek.rows.length, 1);
  assert.ok(
    indexedSeek.planOperators.some((op) => op.includes('IndexSeek')),
    `Expected NodeIndexSeek in plan operators, got: ${indexedSeek.planOperators.join(', ')}`
  );

  // 2. Real Meridian 147-package installed node_modules lockfile store
  const realLockfile = queryRlDatabase(
    'data/meridian_real_lockfile.rl',
    'MATCH (l:Library) RETURN count(l) AS totalLibs, sum(CASE WHEN l.licenseRisk = "strict" THEN 1 ELSE 0 END) AS strictCount',
    null,
    true
  );
  assert.equal(realLockfile.error, null);
  assert.ok(Number(realLockfile.rows[0].totalLibs) >= 140, 'Expected >=140 real packages in meridian_real_lockfile.rl');
  assert.equal(Number(realLockfile.rows[0].strictCount), 0);

  // 3. Enterprise 501-package supply chain store with 2 deep strict traps (4-hop & 5-hop)
  const enterprise = queryRlDatabase(
    'data/enterprise_supply_chain.rl',
    'MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(risky:Library) WHERE risky.licenseRisk = "strict" RETURN risky.baseName AS name, length(p) AS depth ORDER BY depth ASC',
    null,
    true
  );
  assert.equal(enterprise.error, null);
  assert.equal(enterprise.rows.length, 2);
  assert.deepEqual(
    enterprise.rows.map((r) => Number(r.depth)),
    [4, 5]
  );
});

test('Release-to-Release Time-Travel Diff detects REGRESSION and IMPROVED transitions accurately', async () => {
  const auditGraph = (graph: NonNullable<ReturnType<typeof parseProjectManifest>['graph']>) => {
    const session = openNativeRelateStore(':memory:');
    try {
      ingestGraphBatchNative(session.conn, graph);
      return runProjectRiskAudit(session.executor);
    } finally {
      session.close();
    }
  };

  const regression = await diffProjectManifests({
    beforeRaw: RELEASE_DIFF_SAMPLE_BEFORE,
    beforeFileName: 'northstar-v1.0-lock.json',
    afterRaw: RELEASE_DIFF_SAMPLE_AFTER,
    afterFileName: 'northstar-v1.1-pr-lock.json',
    auditGraph,
  });
  assert.equal(regression.verdict, 'REGRESSION');
  assert.equal(regression.before.strictLicenseCount, 0);
  assert.equal(regression.after.strictLicenseCount, 1);
  assert.equal(regression.newStrictTraps.length, 1);
  assert.ok(regression.newStrictTraps[0].targetName.includes('legacy-pdf-core'));
  assert.equal(regression.newStrictTraps[0].culpritDirectPackage, 'checkout-kit 3.2.1');
  assert.equal(regression.newStrictTraps[0].pathNames.length, 5);
  assert.ok(regression.newCircularLoops.length >= 1);

  const improved = await diffProjectManifests({
    beforeRaw: RELEASE_DIFF_SAMPLE_AFTER,
    beforeFileName: 'northstar-v1.1-pr-lock.json',
    afterRaw: RELEASE_DIFF_SAMPLE_BEFORE,
    afterFileName: 'northstar-v1.0-lock.json',
    auditGraph,
  });
  assert.equal(improved.verdict, 'IMPROVED');
  assert.equal(improved.resolvedStrictTraps.length, 1);
  assert.ok(improved.resolvedStrictTraps[0].targetName.includes('legacy-pdf-core'));
});

test('Apply Safe Swap & Export rewrites package-lock.json, package.json, and requirements.txt cleanly with zero strict traps', () => {
  // 1. package-lock.json
  const lockRaw = fs.readFileSync('sample-test-project-lock.json', 'utf8');
  const lockRes = parseProjectManifest(lockRaw, 'sample-test-project-lock.json', { maxPackages: 5000 });
  assert.ok(lockRes.graph, lockRes.error || 'Expected parsed lockfile graph');
  const lockParsed = lockRes.graph;
  const swappedLock = buildSwappedManifestExport({
    source: {
      fileName: 'sample-test-project-lock.json',
      rawText: lockRaw,
      format: lockParsed.format,
      formatLabel: lockParsed.formatLabel,
      initialNodes: lockParsed.nodes,
    },
    targetBaseName: 'document-layout',
    replacement: { name: 'pdfkit', version: '0.15.0', license: 'MIT' },
    additionalRemovals: [{ baseName: 'legacy-pdf-core', displayName: 'legacy-pdf-core 0.9.4' }],
    survivingNodes: lockParsed.nodes.map((n, i) => ({
      internalId: i,
      uid: n.id,
      name: n.displayName,
      labels: n.isRoot ? ['YourApp'] : ['Library'],
      primaryLabel: n.isRoot ? 'YourApp' : 'Library',
      properties: {
        name: n.displayName,
        baseName: n.baseName,
        version: n.version,
        license: n.license,
        licenseRisk: n.licenseRisk,
      },
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    })),
    fallbackProjectName: lockParsed.projectName,
  });
  assert.ok(swappedLock.content.includes('"pdfkit"'));
  assert.ok(!swappedLock.content.includes('legacy-pdf-core'));
  assert.ok(!swappedLock.content.includes('document-layout'));

  // Re-parse and re-audit swapped lockfile inside native Relate to prove 0 strict licenses!
  const reRes = parseProjectManifest(swappedLock.content, swappedLock.fileName, { maxPackages: 5000 });
  assert.ok(reRes.graph, reRes.error || 'Expected re-parsed swapped lockfile');
  const session = openNativeRelateStore(':memory:');
  try {
    ingestGraphBatchNative(session.conn, reRes.graph);
    const reAudit = runProjectRiskAudit(session.executor);
    assert.equal(reAudit.strictLicenseCount, 0, 'Swapped lockfile must have 0 strict licenses');
  } finally {
    session.close();
  }

  // 2. package.json
  const pkgRaw = JSON.stringify(
    {
      name: 'demo-app',
      version: '1.0.0',
      dependencies: { react: '^19.0.0', 'document-layout': '^1.3.2' },
    },
    null,
    2
  );
  const pkgRes = parseProjectManifest(pkgRaw, 'package.json');
  assert.ok(pkgRes.graph);
  const swappedPkg = buildSwappedManifestExport({
    source: {
      fileName: 'package.json',
      rawText: pkgRaw,
      format: pkgRes.graph.format,
      formatLabel: pkgRes.graph.formatLabel,
      initialNodes: pkgRes.graph.nodes,
    },
    targetBaseName: 'document-layout',
    replacement: { name: 'pdfkit', version: '0.15.0', license: 'MIT' },
    additionalRemovals: [],
    survivingNodes: [],
    fallbackProjectName: 'demo-app',
  });
  const parsedPkgOut = JSON.parse(swappedPkg.content);
  assert.equal(parsedPkgOut.dependencies.pdfkit, '^0.15.0');
  assert.equal(parsedPkgOut.dependencies['document-layout'], undefined);

  // 3. requirements.txt
  const reqRaw = 'fastapi==0.115.0\npymupdf==1.24.0\n';
  const reqRes = parseProjectManifest(reqRaw, 'requirements.txt');
  assert.ok(reqRes.graph);
  const swappedReq = buildSwappedManifestExport({
    source: {
      fileName: 'requirements.txt',
      rawText: reqRaw,
      format: reqRes.graph.format,
      formatLabel: reqRes.graph.formatLabel,
      initialNodes: reqRes.graph.nodes,
    },
    targetBaseName: 'pymupdf',
    replacement: { name: 'pypdf', version: '4.3.1', license: 'BSD-3-Clause' },
    additionalRemovals: [],
    survivingNodes: [],
    fallbackProjectName: 'python-api',
  });
  assert.ok(swappedReq.content.includes('pypdf==4.3.1'));
  assert.ok(!swappedReq.content.includes('pymupdf'));

  // 4. Cargo.lock (inline dependencies array + transitive mupdf AGPL-3.0 removal + lopdf MIT injection)
  const cargoRaw = [
    '# Cargo.lock test fixture',
    'version = 3',
    '',
    '[[package]]',
    'name = "acme-rust-api"',
    'version = "0.1.0"',
    'dependencies = ["axum 0.7.5", "pdf-bridge 1.0.0"]',
    '',
    '[[package]]',
    'name = "axum"',
    'version = "0.7.5"',
    '',
    '[[package]]',
    'name = "pdf-bridge"',
    'version = "1.0.0"',
    'dependencies = ["mupdf 0.4.3"]',
    '',
    '[[package]]',
    'name = "mupdf"',
    'version = "0.4.3"',
    '',
  ].join('\n');
  const cargoRes = parseProjectManifest(cargoRaw, 'Cargo.lock');
  assert.ok(cargoRes.graph);
  const swappedCargo = buildSwappedManifestExport({
    source: {
      fileName: 'Cargo.lock',
      rawText: cargoRaw,
      format: cargoRes.graph.format,
      formatLabel: cargoRes.graph.formatLabel,
      initialNodes: cargoRes.graph.nodes,
    },
    targetBaseName: 'pdf-bridge',
    replacement: { name: 'lopdf', version: '0.34.0', license: 'MIT' },
    additionalRemovals: [{ baseName: 'mupdf', displayName: 'mupdf 0.4.3' }],
    survivingNodes: [],
    fallbackProjectName: 'acme-rust-api',
  });
  assert.ok(swappedCargo.content.includes('"lopdf 0.34.0"'), 'Expected lopdf wired into parent Cargo.lock dependencies');
  assert.ok(swappedCargo.content.includes('name = "lopdf"'), 'Expected [[package]] block for lopdf');
  assert.ok(!swappedCargo.content.includes('pdf-bridge'), 'Expected pdf-bridge removed from Cargo.lock');
  assert.ok(!swappedCargo.content.includes('mupdf'), 'Expected transitive AGPL mupdf removed from Cargo.lock');

  // Re-parse and re-audit swapped Cargo.lock inside native Relate to prove 0 strict licenses!
  const reCargoRes = parseProjectManifest(swappedCargo.content, swappedCargo.fileName);
  assert.ok(reCargoRes.graph);
  const cargoSession = openNativeRelateStore(':memory:');
  try {
    ingestGraphBatchNative(cargoSession.conn, reCargoRes.graph);
    const reCargoAudit = runProjectRiskAudit(cargoSession.executor);
    assert.equal(reCargoAudit.strictLicenseCount, 0, 'Swapped Cargo.lock must re-audit with 0 strict licenses');
    assert.ok(
      reCargoRes.graph.nodes.some((n) => n.baseName === 'lopdf'),
      'Expected lopdf node present in re-parsed Cargo.lock graph'
    );
  } finally {
    cargoSession.close();
  }
});

