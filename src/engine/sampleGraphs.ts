import { REALISTIC_SAMPLE_LOCKFILE } from './dependencyParser';

export type SamplePresetId = 'storefront' | 'saas' | 'enterprise';

export interface SamplePresetMeta {
  id: SamplePresetId;
  name: string;
  fileName: string;
  nodesLabel: string;
  edgesLabel: string;
  trapsLabel: string;
  ecosystem: string;
}

export const SAMPLE_PRESETS: SamplePresetMeta[] = [
  {
    id: 'storefront',
    name: 'Northstar Storefront',
    fileName: 'sample-test-project-lock.json',
    nodesLabel: '14 nodes',
    edgesLabel: '19 edges',
    trapsLabel: '1 strict · 1 loop',
    ecosystem: 'npm lockfile',
  },
  {
    id: 'saas',
    name: 'SaaS Monorepo',
    fileName: 'meridian-saas-monorepo-lock.json',
    nodesLabel: '65 nodes',
    edgesLabel: '115+ edges',
    trapsLabel: '1 buried AGPL · 2 review',
    ecosystem: 'npm lockfile',
  },
  {
    id: 'enterprise',
    name: 'Enterprise Supply Chain',
    fileName: 'meridian-enterprise-chain-lock.json',
    nodesLabel: '180 nodes',
    edgesLabel: '330+ edges',
    trapsLabel: '2 deep traps · 3 dupes',
    ecosystem: 'npm lockfile',
  },
];

function generateSyntheticLockfile(options: {
  projectName: string;
  totalLibraries: number;
  includeSecondStrictTrap: boolean;
}): string {
  const { projectName, totalLibraries, includeSecondStrictTrap } = options;

  const packages: Record<
    string,
    {
      name?: string;
      version: string;
      license?: string;
      dependencies?: Record<string, string>;
    }
  > = {
    '': {
      name: projectName,
      version: '2.4.0',
      license: 'MIT',
      dependencies: {},
    },
  };

  const rootDeps = packages[''].dependencies!;

  // Core shared hub (high blast-radius weak spot)
  packages['node_modules/shared-crypto'] = {
    version: '4.0.2',
    license: 'MIT',
    dependencies: { 'buffer-utils': '^2.1.0' },
  };
  packages['node_modules/buffer-utils'] = {
    version: '2.1.0',
    license: 'Apache-2.0',
  };

  // Duplicate lodash versions (bundle bloat / version conflict)
  packages['node_modules/lodash'] = { version: '4.17.21', license: 'MIT' };
  packages['node_modules/analytics-hub/node_modules/lodash'] = {
    version: '3.10.1',
    license: 'MIT',
  };

  // Buried 5-hop AGPL-3.0 chain (root -> billing-portal -> invoice-studio -> pdf-composer -> render-bridge -> hidden-agpl-raster)
  rootDeps['billing-portal'] = '^3.1.0';
  packages['node_modules/billing-portal'] = {
    version: '3.1.0',
    license: 'MIT',
    dependencies: { 'invoice-studio': '^2.0.4', 'shared-crypto': '^4.0.2' },
  };
  packages['node_modules/invoice-studio'] = {
    version: '2.0.4',
    license: 'MIT',
    dependencies: { 'pdf-composer': '^1.5.0', 'shared-crypto': '^4.0.2' },
  };
  packages['node_modules/pdf-composer'] = {
    version: '1.5.0',
    license: 'MIT',
    dependencies: { 'render-bridge': '^0.9.1' },
  };
  packages['node_modules/render-bridge'] = {
    version: '0.9.1',
    license: 'MIT',
    dependencies: { 'hidden-agpl-raster': '^0.7.2' },
  };
  packages['node_modules/hidden-agpl-raster'] = {
    version: '0.7.2',
    license: 'AGPL-3.0-only',
  };

  // Review license chain (LGPL-3.0-only)
  rootDeps['media-pipeline'] = '^1.8.0';
  packages['node_modules/media-pipeline'] = {
    version: '1.8.0',
    license: 'MIT',
    dependencies: { 'codec-wrapper': '^2.5.1', 'shared-crypto': '^4.0.2' },
  };
  packages['node_modules/codec-wrapper'] = {
    version: '2.5.1',
    license: 'LGPL-3.0-only',
  };

  // Circular dependency loop (auth-core <-> session-guard)
  rootDeps['auth-core'] = '^4.2.0';
  packages['node_modules/auth-core'] = {
    version: '4.2.0',
    license: 'MIT',
    dependencies: { 'session-guard': '^2.0.1', 'shared-crypto': '^4.0.2' },
  };
  packages['node_modules/session-guard'] = {
    version: '2.0.1',
    license: 'MIT',
    dependencies: { 'auth-core': '^4.2.0' },
  };

  // Analytics hub with duplicate lodash
  rootDeps['analytics-hub'] = '^2.3.0';
  packages['node_modules/analytics-hub'] = {
    version: '2.3.0',
    license: 'Apache-2.0',
    dependencies: { lodash: '^3.10.1', 'shared-crypto': '^4.0.2' },
  };

  // Optional second deep strict GPL-3.0 trap for enterprise preset
  if (includeSecondStrictTrap) {
    rootDeps['export-scheduler'] = '^1.4.0';
    packages['node_modules/export-scheduler'] = {
      version: '1.4.0',
      license: 'MIT',
      dependencies: { 'report-worker': '^3.2.0', 'shared-crypto': '^4.0.2' },
    };
    packages['node_modules/report-worker'] = {
      version: '3.2.0',
      license: 'Apache-2.0',
      dependencies: { 'chart-layout': '^1.1.0' },
    };
    packages['node_modules/chart-layout'] = {
      version: '1.1.0',
      license: 'MIT',
      dependencies: { 'legacy-gpl-plotter': '^0.5.3' },
    };
    packages['node_modules/legacy-gpl-plotter'] = {
      version: '0.5.3',
      license: 'GPL-3.0-only',
    };

    // Second review license + second duplicate version
    rootDeps['telemetry-router'] = '^1.9.0';
    packages['node_modules/telemetry-router'] = {
      version: '1.9.0',
      license: 'MIT',
      dependencies: { 'mpl-transport': '^1.2.0', 'shared-crypto': '^4.0.2' },
    };
    packages['node_modules/mpl-transport'] = {
      version: '1.2.0',
      license: 'MPL-2.0',
    };
  }

  // Fill realistic domain microservice modules up to totalLibraries
  const servicePrefixes = [
    'ui-kit',
    'api-client',
    'cache-layer',
    'queue-worker',
    'search-index',
    'router-core',
    'schema-check',
    'metrics-sdk',
    'storage-sync',
    'edge-proxy',
  ];
  const permissiveLicenses = ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC'];

  const existingCount = Object.keys(packages).length - 1;
  const remaining = Math.max(0, totalLibraries - existingCount);

  const createdNames: string[] = [];
  for (let i = 0; i < remaining; i++) {
    const group = servicePrefixes[i % servicePrefixes.length];
    const tier = Math.floor(i / servicePrefixes.length) + 1;
    const pkgName = `${group}-mod-${tier}`;
    const version = `${(i % 4) + 1}.${(i * 3) % 10}.${i % 7}`;
    const license = permissiveLicenses[i % permissiveLicenses.length];
    const deps: Record<string, string> = {};

    // Connect first tier to root, deeper tiers to prior modules + shared hubs
    if (tier === 1) {
      rootDeps[pkgName] = `^${version}`;
    } else {
      const parentName = createdNames[i - servicePrefixes.length];
      if (parentName) {
        const parentEntry = packages[`node_modules/${parentName}`];
        if (parentEntry) {
          parentEntry.dependencies = parentEntry.dependencies ?? {};
          parentEntry.dependencies[pkgName] = `^${version}`;
        }
      }
    }

    // Add realistic cross-edges to create a dense dependency graph
    if (i % 4 === 0) {
      deps['shared-crypto'] = '^4.0.2';
    }
    if (i % 5 === 0) {
      deps['lodash'] = '^4.17.21';
    }
    if (i >= 2 && i % 3 === 0) {
      const crossTarget = createdNames[i - 2];
      if (crossTarget && crossTarget !== pkgName) {
        deps[crossTarget] = '^1.0.0';
      }
    }

    packages[`node_modules/${pkgName}`] = {
      version,
      license,
      ...(Object.keys(deps).length > 0 ? { dependencies: deps } : {}),
    };
    createdNames.push(pkgName);
  }

  return JSON.stringify(
    {
      name: projectName,
      version: '2.4.0',
      lockfileVersion: 3,
      packages,
    },
    null,
    2
  );
}

export function getSamplePresetLockfile(id: SamplePresetId): {
  fileName: string;
  content: string;
} {
  if (id === 'storefront') {
    return {
      fileName: 'sample-test-project-lock.json',
      content: REALISTIC_SAMPLE_LOCKFILE,
    };
  }
  if (id === 'saas') {
    return {
      fileName: 'meridian-saas-monorepo-lock.json',
      content: generateSyntheticLockfile({
        projectName: 'meridian-saas-monorepo',
        totalLibraries: 64,
        includeSecondStrictTrap: false,
      }),
    };
  }
  return {
    fileName: 'meridian-enterprise-chain-lock.json',
    content: generateSyntheticLockfile({
      projectName: 'meridian-enterprise-chain',
      totalLibraries: 179,
      includeSecondStrictTrap: true,
    }),
  };
}
