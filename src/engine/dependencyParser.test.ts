import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRelateImportScript,
  classifyLicense,
  parseProjectManifest,
} from './dependencyParser';

test('classifyLicense distinguishes permissive, review, strict, and dual OR licenses accurately', () => {
  assert.equal(classifyLicense('MIT').risk, 'safe');
  assert.equal(classifyLicense('Apache-2.0').risk, 'safe');
  assert.equal(classifyLicense('LGPL-3.0-or-later').risk, 'review');
  assert.equal(classifyLicense('MPL-2.0').risk, 'review');
  assert.equal(classifyLicense('GPL-3.0-only').risk, 'strict');
  assert.equal(classifyLicense('AGPL-3.0').risk, 'strict');
  assert.equal(classifyLicense('UNLICENSED').risk, 'strict');
  assert.equal(classifyLicense('(MIT OR GPL-3.0)').risk, 'safe');
  assert.equal(classifyLicense('').risk, 'unknown');
});

test('parseProjectManifest parses npm package-lock.json v3 with multi-hop chains and duplicate versions', () => {
  const lockfile = JSON.stringify({
    name: 'acme-store',
    version: '2.1.0',
    lockfileVersion: 3,
    packages: {
      '': {
        name: 'acme-store',
        version: '2.1.0',
        license: 'MIT',
        dependencies: {
          'billing-kit': '^1.0.0',
          'analytics-sdk': '^2.0.0',
        },
      },
      'node_modules/billing-kit': {
        version: '1.2.0',
        license: 'MIT',
        dependencies: {
          'report-builder': '^3.0.0',
          lodash: '^4.17.21',
        },
      },
      'node_modules/report-builder': {
        version: '3.1.0',
        license: 'Apache-2.0',
        dependencies: {
          'pdf-core': '^0.9.0',
        },
      },
      'node_modules/pdf-core': {
        version: '0.9.4',
        license: 'GPL-3.0-only',
      },
      'node_modules/analytics-sdk': {
        version: '2.0.1',
        license: 'ISC',
        dependencies: {
          lodash: '^3.10.1',
        },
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
  });

  const { graph, error } = parseProjectManifest(lockfile, 'package-lock.json');
  assert.equal(error, null);
  assert.ok(graph);
  assert.equal(graph.projectName, 'acme-store');
  assert.equal(graph.format, 'package-lock');

  const pdfNode = graph.nodes.find((n) => n.baseName === 'pdf-core');
  assert.ok(pdfNode);
  assert.equal(pdfNode.licenseRisk, 'strict');
  assert.equal(pdfNode.depth, 3);

  const lodashNodes = graph.nodes.filter((n) => n.baseName === 'lodash');
  assert.equal(lodashNodes.length, 2);

  const cypher = buildRelateImportScript(graph);
  assert.ok(cypher.includes(':StrictLicense:Library'));
  assert.ok(cypher.includes(':YourApp:ProjectRoot'));
  assert.ok(cypher.includes('-[:DEPENDS_ON]->'));
});

test('parseProjectManifest parses Python requirements.txt, Rust Cargo.lock, and plain text chains', () => {
  const reqRes = parseProjectManifest('fastapi==0.115.0\nuvicorn>=0.30.0\n# comment\n', 'requirements.txt');
  assert.equal(reqRes.error, null);
  assert.equal(reqRes.graph?.format, 'requirements-txt');
  assert.equal(reqRes.graph?.totalDiscoveredPackages, 2);

  const cargo = `
[[package]]
name = "edge-proxy"
version = "0.1.0"
dependencies = ["hyper 1.2.0"]

[[package]]
name = "hyper"
version = "1.2.0"
dependencies = ["bytes 1.6.0"]

[[package]]
name = "bytes"
version = "1.6.0"
`;
  const cargoRes = parseProjectManifest(cargo, 'Cargo.lock');
  assert.equal(cargoRes.error, null);
  assert.equal(cargoRes.graph?.format, 'cargo-lock');
  assert.equal(cargoRes.graph?.edges.length, 2);

  const plainRes = parseProjectManifest(
    [
      'My App -> Checkout (MIT) -> Invoice Tool (MIT) -> Legacy PDF (GPL-3.0)',
      'My App -> Analytics (Apache-2.0) -> Shared Utils (MIT)',
      'Checkout -> Shared Utils (MIT)',
    ].join('\n'),
    'notes.txt'
  );
  assert.equal(plainRes.error, null);
  assert.equal(plainRes.graph?.nodes.filter((n) => n.baseName === 'My App').length, 1);
  assert.equal(plainRes.graph?.nodes.length, 6);
  assert.equal(plainRes.graph?.edges.length, 6);
  assert.equal(
    plainRes.graph?.nodes.find((n) => n.baseName === 'Legacy PDF')?.licenseRisk,
    'strict'
  );
});

test('parseProjectManifest returns clear plain-English error for empty or invalid JSON', () => {
  const emptyRes = parseProjectManifest('   ');
  assert.equal(emptyRes.graph, null);
  assert.ok(emptyRes.error && emptyRes.error.includes('empty'));

  const badJson = parseProjectManifest('{ not valid json', 'package-lock.json');
  assert.equal(badJson.graph, null);
  assert.ok(badJson.error && badJson.error.includes('Could not read'));
});

test('offline SPDX catalog enriches Python, Rust, and Yarn packages cleanly without overriding explicit licenses', () => {
  const pyRes = parseProjectManifest(
    'fastapi==0.115.0\npsycopg2==2.9.9\nmysqlclient==2.2.4\npymupdf==1.24.0\nmysqlclient-custom==1.0.0 # MIT\n',
    'requirements.txt'
  );
  assert.equal(pyRes.error, null);
  assert.ok(pyRes.graph);
  assert.equal(pyRes.graph.nodes.find((n) => n.baseName === 'fastapi')?.licenseRisk, 'safe');
  assert.equal(pyRes.graph.nodes.find((n) => n.baseName === 'psycopg2')?.licenseRisk, 'review');
  assert.equal(pyRes.graph.nodes.find((n) => n.baseName === 'mysqlclient')?.licenseRisk, 'strict');
  assert.equal(pyRes.graph.nodes.find((n) => n.baseName === 'pymupdf')?.licenseRisk, 'strict');
  // Explicit file license must always take precedence over catalog
  const overrideRes = classifyLicense('MIT', 'mysqlclient');
  assert.equal(overrideRes.risk, 'safe');
  assert.equal(overrideRes.license, 'MIT');

  const cargoRes = parseProjectManifest(
    `
[[package]]
name = "service-api"
version = "0.1.0"
dependencies = ["tokio 1.38.0", "serde 1.0.203"]

[[package]]
name = "tokio"
version = "1.38.0"

[[package]]
name = "serde"
version = "1.0.203"
`,
    'Cargo.lock'
  );
  assert.equal(cargoRes.error, null);
  assert.equal(cargoRes.graph?.nodes.find((n) => n.baseName === 'tokio')?.licenseRisk, 'safe');
  assert.equal(cargoRes.graph?.nodes.find((n) => n.baseName === 'serde')?.licenseRisk, 'safe');
});

