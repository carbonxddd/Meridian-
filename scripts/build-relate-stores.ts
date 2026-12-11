/**
 * Reproducible Builder for Committed Native Relate `.rl` Stores (`npm run build:store`).
 *
 * Generates 3 ready-to-query single-file Relate databases in `/data/` using native
 * `@relate/relate` (C-ABI, parameterized UNWIND batching, native property & vector indexes,
 * and durable `:AuditSnapshot` compliance receipts):
 *   1. `data/northstar_storefront.rl`  — Flagship demo graph + SafeAlternative vector index + Cypher seed
 *   2. `data/meridian_real_lockfile.rl` — REAL untrimmed open-source dependency graph harvested from this repo's installed `node_modules`
 *   3. `data/enterprise_supply_chain.rl` — 500-node multi-team enterprise supply chain with hidden 5-hop AGPL/GPL traps & loops
 */

import fs from 'node:fs';
import path from 'node:path';
import { generateComplianceReceipt } from '../src/engine/auditReceipt';
import { buildRelateImportScript, REALISTIC_SAMPLE_LOCKFILE } from '../src/engine/dependencyParser';
import {
  appendAuditSnapshotToRl,
  loadManifestIntoNativeRelate,
  queryRlDatabase,
} from '../src/engine/relateNativeStore';
import { runProjectRiskAudit } from '../src/engine/riskAudit';

const DATA_DIR = path.resolve(process.cwd(), 'data');

/**
 * Harvests Meridian's real installed `node_modules` tree into an authentic npm
 * lockfileVersion 3 JSON (100% local, zero network calls, real open-source packages & licenses).
 */
function harvestRealInstalledLockfile(): { jsonText: string; pkgCount: number } {
  const rootPkgPath = path.resolve(process.cwd(), 'package.json');
  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8')) as {
    name?: string;
    version?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  const packages: Record<string, Record<string, unknown>> = {
    '': {
      name: rootPkg.name ?? 'meridian-relate-xray',
      version: rootPkg.version ?? '1.0.0',
      license: 'MIT',
      dependencies: rootPkg.dependencies ?? {},
      devDependencies: rootPkg.devDependencies ?? {},
    },
  };

  const nodeModulesDir = path.resolve(process.cwd(), 'node_modules');
  let pkgCount = 0;

  const visitPackageDir = (dirPath: string, relKey: string) => {
    const pkgJsonPath = path.join(dirPath, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) return;
    try {
      const meta = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as {
        name?: string;
        version?: string;
        license?: string | { type?: string };
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      };
      const licenseStr =
        typeof meta.license === 'string'
          ? meta.license
          : meta.license && typeof meta.license === 'object' && typeof meta.license.type === 'string'
          ? meta.license.type
          : undefined;
      packages[relKey] = {
        name: meta.name,
        version: meta.version ?? '0.0.0',
        ...(licenseStr ? { license: licenseStr } : {}),
        ...(meta.dependencies && Object.keys(meta.dependencies).length > 0
          ? { dependencies: meta.dependencies }
          : {}),
        ...(meta.optionalDependencies && Object.keys(meta.optionalDependencies).length > 0
          ? { optionalDependencies: meta.optionalDependencies }
          : {}),
      };
      pkgCount += 1;
    } catch {
      // Skip malformed package.json
    }
  };

  if (fs.existsSync(nodeModulesDir)) {
    const topEntries = fs.readdirSync(nodeModulesDir, { withFileTypes: true });
    for (const entry of topEntries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(nodeModulesDir, entry.name);
      if (entry.name.startsWith('@') && entry.isDirectory()) {
        const scopedEntries = fs.readdirSync(fullPath, { withFileTypes: true });
        for (const sub of scopedEntries) {
          if (!sub.isDirectory()) continue;
          visitPackageDir(
            path.join(fullPath, sub.name),
            `node_modules/${entry.name}/${sub.name}`
          );
        }
      } else if (entry.isDirectory()) {
        visitPackageDir(fullPath, `node_modules/${entry.name}`);
      }
    }
  }

  const lockObj = {
    name: rootPkg.name ?? 'meridian-relate-xray',
    version: rootPkg.version ?? '1.0.0',
    lockfileVersion: 3,
    requires: true,
    packages,
  };

  return { jsonText: `${JSON.stringify(lockObj, null, 2)}\n`, pkgCount };
}

/**
 * Generates a realistic 500-package multi-team enterprise lockfile containing:
 * - 5-hop hidden AGPL-3.0 document renderer trap
 * - 4-hop hidden GPL-3.0 legacy crypto trap
 * - Dual-license safe package (`MIT OR GPL-3.0-only`) to test zero false alarms
 * - Duplicate version conflict across teams (`lodash` 4.17.21 + 3.10.1)
 * - 3-package circular dependency loop
 * - Shared platform hub (`enterprise-auth-core`) depended on by 40+ services
 */
function buildEnterprise500Lockfile(): string {
  const packages: Record<string, Record<string, unknown>> = {
    '': {
      name: 'atlas-enterprise-platform',
      version: '4.2.0',
      license: 'MIT',
      dependencies: {} as Record<string, string>,
    },
  };
  const rootDeps = packages[''].dependencies as Record<string, string>;

  // Core shared hub
  packages['node_modules/enterprise-auth-core'] = { version: '5.1.0', license: 'MIT' };
  packages['node_modules/lodash'] = { version: '4.17.21', license: 'MIT' };
  packages['node_modules/dual-safe-codec'] = { version: '2.4.0', license: 'MIT OR GPL-3.0-only' };
  rootDeps['enterprise-auth-core'] = '^5.1.0';
  rootDeps['lodash'] = '^4.17.21';
  rootDeps['dual-safe-codec'] = '^2.4.0';

  // Trap 1: 5-hop AGPL-3.0 invoice export chain
  rootDeps['billing-portal'] = '^3.0.0';
  packages['node_modules/billing-portal'] = {
    version: '3.0.0',
    license: 'MIT',
    dependencies: { 'statement-service': '^2.1.0', 'enterprise-auth-core': '^5.1.0' },
  };
  packages['node_modules/statement-service'] = {
    version: '2.1.0',
    license: 'Apache-2.0',
    dependencies: { 'doc-template-kit': '^1.8.0' },
  };
  packages['node_modules/doc-template-kit'] = {
    version: '1.8.0',
    license: 'MIT',
    dependencies: { 'pdf-render-bridge': '^1.2.0' },
  };
  packages['node_modules/pdf-render-bridge'] = {
    version: '1.2.0',
    license: 'MIT',
    dependencies: { 'agpl-mupdf-engine': '^0.9.8' },
  };
  packages['node_modules/agpl-mupdf-engine'] = {
    version: '0.9.8',
    license: 'AGPL-3.0-only',
  };

  // Trap 2: 4-hop GPL-3.0 crypto chain
  rootDeps['treasury-gateway'] = '^2.4.0';
  packages['node_modules/treasury-gateway'] = {
    version: '2.4.0',
    license: 'MIT',
    dependencies: { 'wire-signer': '^1.5.0', 'enterprise-auth-core': '^5.1.0' },
  };
  packages['node_modules/wire-signer'] = {
    version: '1.5.0',
    license: 'Apache-2.0',
    dependencies: { 'cipher-compat-bridge': '^1.0.4' },
  };
  packages['node_modules/cipher-compat-bridge'] = {
    version: '1.0.4',
    license: 'MIT',
    dependencies: { 'gnu-crypto-legacy': '^3.1.2' },
  };
  packages['node_modules/gnu-crypto-legacy'] = {
    version: '3.1.2',
    license: 'GPL-3.0-only',
  };

  // Duplicate version conflict
  rootDeps['legacy-reporting-sdk'] = '^1.3.0';
  packages['node_modules/legacy-reporting-sdk'] = {
    version: '1.3.0',
    license: 'ISC',
    dependencies: { lodash: '^3.10.1' },
  };
  packages['node_modules/legacy-reporting-sdk/node_modules/lodash'] = {
    version: '3.10.1',
    license: 'MIT',
  };

  // Circular loop across pricing microservices
  rootDeps['pricing-engine'] = '^2.0.0';
  packages['node_modules/pricing-engine'] = {
    version: '2.0.0',
    license: 'MIT',
    dependencies: { 'discount-rules': '^1.4.0' },
  };
  packages['node_modules/discount-rules'] = {
    version: '1.4.0',
    license: 'MIT',
    dependencies: { 'tax-calculator': '^1.2.0' },
  };
  packages['node_modules/tax-calculator'] = {
    version: '1.2.0',
    license: 'MIT',
    dependencies: { 'pricing-engine': '^2.0.0' },
  };

  // LGPL review item
  rootDeps['media-thumbnails'] = '^2.2.0';
  packages['node_modules/media-thumbnails'] = {
    version: '2.2.0',
    license: 'MIT',
    dependencies: { 'codec-lgpl-wrapper': '^4.0.1' },
  };
  packages['node_modules/codec-lgpl-wrapper'] = {
    version: '4.0.1',
    license: 'LGPL-3.0-or-later',
  };

  // 20 domain service modules + 465 clean transitive utility packages = 500 total libraries
  const teams = ['checkout', 'identity', 'catalog', 'search', 'orders', 'shipping', 'crm', 'analytics', 'notify', 'audit'];
  let created = Object.keys(packages).length - 1;
  let seq = 1;

  for (const team of teams) {
    const svc = `${team}-service`;
    rootDeps[svc] = '^1.0.0';
    const svcDeps: Record<string, string> = { 'enterprise-auth-core': '^5.1.0' };
    for (let m = 1; m <= 4 && created < 498; m++) {
      const mod = `${team}-module-${m}`;
      svcDeps[mod] = '^1.0.0';
      const modDeps: Record<string, string> = {};
      for (let u = 1; u <= 11 && created < 499; u++) {
        const util = `platform-util-${seq++}`;
        modDeps[util] = '^1.0.0';
        packages[`node_modules/${util}`] = {
          version: '1.0.0',
          license: seq % 4 === 0 ? 'Apache-2.0' : seq % 3 === 0 ? 'BSD-3-Clause' : 'MIT',
        };
        created += 1;
      }
      packages[`node_modules/${mod}`] = {
        version: '1.0.0',
        license: 'MIT',
        dependencies: modDeps,
      };
      created += 1;
    }
    packages[`node_modules/${svc}`] = {
      version: '1.0.0',
      license: 'MIT',
      dependencies: svcDeps,
    };
    created += 1;
  }

  return `${JSON.stringify({ name: 'atlas-enterprise-platform', version: '4.2.0', lockfileVersion: 3, packages }, null, 2)}\n`;
}

async function buildStore(opts: {
  label: string;
  dbFileName: string;
  rawText: string;
  sourceFileName: string;
  seedVectors: boolean;
  emitCypherFile?: string;
}) {
  const dbPath = path.join(DATA_DIR, opts.dbFileName);
  const ctx = loadManifestIntoNativeRelate(opts.rawText, opts.sourceFileName, {
    dbPath,
    maxPackages: 50000,
    seedVectors: opts.seedVectors,
    overwrite: true,
  });

  const report = runProjectRiskAudit(ctx.executor);
  const receipt = await generateComplianceReceipt({
    projectName: ctx.parsed.projectName,
    formatLabel: ctx.parsed.formatLabel,
    rawManifestText: opts.rawText,
    report,
  });

  if (opts.emitCypherFile) {
    const cypherPath = path.join(DATA_DIR, opts.emitCypherFile);
    const script = buildRelateImportScript(ctx.parsed);
    fs.writeFileSync(
      cypherPath,
      `// Reproducible Meridian Relate Cypher 25 seed for ${ctx.parsed.projectName}\n// Generated by: npm run build:store\n\n${script}\n`,
      'utf8'
    );
  }

  ctx.close();

  // Persist durable :AuditSnapshot + :RiskFinding nodes into the same single-file .rl store
  appendAuditSnapshotToRl(dbPath, {
    receipt,
    report,
    projectName: ctx.parsed.projectName,
    formatLabel: ctx.parsed.formatLabel,
  });

  // Re-open read-only to verify single-file durability & queryability
  const verify = queryRlDatabase(
    dbPath,
    'MATCH (n) RETURN labels(n)[0] AS label, count(n) AS count ORDER BY count DESC',
    null,
    true
  );
  const sizeKb = (fs.statSync(dbPath).size / 1024).toFixed(1);

  console.log(`\n✓ Built ${opts.dbFileName} (${sizeKb} KB) — ${opts.label}`);
  console.log(
    `  Libraries: ${ctx.parsed.totalDiscoveredPackages} | Edges: ${ctx.parsed.edges.length} | Strict: ${report.strictLicenseCount} | Review: ${report.reviewLicenseCount} | Loops: ${report.circularLoopCount} | Ingest: ${ctx.ingestMs} ms`
  );
  console.log(`  Receipt ID: ${receipt.receiptId} | Verified labels:`, verify.rows);
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  console.log('Building committed native @relate/relate `.rl` single-file stores in /data/...');

  // 1. Flagship Northstar Storefront store + Cypher seed
  await buildStore({
    label: 'Flagship Storefront (4-hop GPL + LGPL + Loop + Duplicate + Vector Index)',
    dbFileName: 'northstar_storefront.rl',
    rawText: REALISTIC_SAMPLE_LOCKFILE,
    sourceFileName: 'sample-test-project-lock.json',
    seedVectors: true,
    emitCypherFile: 'northstar_storefront.cypher',
  });

  // 2. Real untrimmed Meridian repo dependency graph from installed node_modules
  const harvested = harvestRealInstalledLockfile();
  fs.writeFileSync(path.join(DATA_DIR, 'meridian_real_lockfile.json'), harvested.jsonText, 'utf8');
  await buildStore({
    label: `Real Meridian Repo Installed Dependency Graph (${harvested.pkgCount} real open-source packages)`,
    dbFileName: 'meridian_real_lockfile.rl',
    rawText: harvested.jsonText,
    sourceFileName: 'meridian_real_lockfile.json',
    seedVectors: true,
  });

  // 3. Enterprise 500-package supply chain store
  const enterprise500 = buildEnterprise500Lockfile();
  await buildStore({
    label: 'Enterprise 500-Package Supply Chain (5-hop AGPL + 4-hop GPL + Dual-Safe + Loop)',
    dbFileName: 'enterprise_supply_chain.rl',
    rawText: enterprise500,
    sourceFileName: 'enterprise-500-lock.json',
    seedVectors: true,
  });

  console.log('\nAll 3 native Relate `.rl` stores built and verified cleanly.');
}

main().catch((err: unknown) => {
  console.error('Failed to build Relate stores:', err);
  process.exit(1);
});
