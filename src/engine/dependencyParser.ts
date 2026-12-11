import {
  EXTENDED_OFFLINE_SPDX_CATALOG,
  lookupOfflineAdvisory,
  type OfflineAdvisorySeverity,
} from './offlineIntel';

export type LicenseRiskLevel = 'safe' | 'review' | 'strict' | 'unknown';

export interface ParsedLibraryNode {
  id: string;
  baseName: string;
  version: string;
  displayName: string;
  license: string;
  licenseRisk: LicenseRiskLevel;
  licenseExplanation: string;
  isRoot: boolean;
  isDirect: boolean;
  depth: number;
  devOnly: boolean;
  advisoryId?: string | null;
  advisoryCve?: string | null;
  advisorySeverity?: OfflineAdvisorySeverity | null;
  advisoryFixed?: string | null;
  advisorySummary?: string | null;
}

export interface ParsedDependencyEdge {
  fromId: string;
  toId: string;
  relation: 'DEPENDS_ON';
}

export type SupportedManifestFormat =
  | 'package-lock'
  | 'package-json'
  | 'yarn-lock'
  | 'pnpm-lock'
  | 'requirements-txt'
  | 'cargo-lock'
  | 'plain-list';

export interface ParsedProjectGraph {
  projectName: string;
  format: SupportedManifestFormat;
  formatLabel: string;
  nodes: ParsedLibraryNode[];
  edges: ParsedDependencyEdge[];
  totalDiscoveredPackages: number;
  wasTrimmed: boolean;
  warnings: string[];
}

const MAX_GRAPH_PACKAGES = 300;

const STRICT_LICENSE_PATTERNS: Array<{ re: RegExp; explanation: string }> = [
  {
    re: /\bAGPL\b/i,
    explanation:
      'Strong network share-alike license. Using this in a web service can legally require releasing your private source code.',
  },
  {
    re: /\bGPL\b/i,
    explanation:
      'Strict share-alike license. Distributing software that includes this library can require making your project open source.',
  },
  {
    re: /\bSSPL\b/i,
    explanation:
      'Restricted server-side license. Offering a commercial service built with this library can trigger strict source-sharing rules.',
  },
  {
    re: /\bUNLICENSED\b|\bPROPRIETARY\b|\bCOMMERCIAL\b/i,
    explanation:
      'Private or restricted license. You usually need explicit written permission or a paid agreement before shipping this.',
  },
];

const REVIEW_LICENSE_PATTERNS: Array<{ re: RegExp; explanation: string }> = [
  {
    re: /\bLGPL\b/i,
    explanation:
      'Weak share-alike license. Usually safe if kept separate, but legal review is recommended before bundling.',
  },
  {
    re: /\bMPL\b/i,
    explanation:
      'File-level share-alike license. Changes made directly to this library must be shared back publicly.',
  },
  {
    re: /\bEPL\b|\bCDDL\b|\bEUPL\b|\bCPL\b/i,
    explanation:
      'Reciprocal license with conditions. Check attribution and modification rules before shipping commercially.',
  },
  {
    re: /\bCC-BY-NC\b|\bCC-BY-SA\b|\bBUSL\b|\bBSL\b/i,
    explanation:
      'Conditional or non-commercial license. Verify whether commercial production use is permitted.',
  },
];

const SAFE_LICENSE_PATTERNS: Array<{ re: RegExp; explanation: string }> = [
  {
    re: /\bMIT\b/i,
    explanation:
      'Permissive open license. Free for private and commercial projects with simple copyright notice.',
  },
  {
    re: /\bISC\b/i,
    explanation:
      'Permissive open license similar to MIT. Safe for private and commercial use.',
  },
  {
    re: /\bAPACHE\b/i,
    explanation:
      'Permissive open license with patent protection. Safe for commercial projects with attribution.',
  },
  {
    re: /\bBSD\b/i,
    explanation:
      'Permissive open license. Safe for commercial and private products with attribution.',
  },
  {
    re: /\b0BSD\b|\bUNLICENSE\b|\bCC0\b|\bWTFPL\b|\bZLIB\b|\bBLUEOAK\b|\bARTISTIC\b|\bPYTHON\b|\bPSF\b/i,
    explanation:
      'Permissive open license. Safe for private and commercial applications.',
  },
];

// 100% offline curated SPDX catalog used ONLY as a transparent fallback when
// lockfile formats (yarn.lock, pnpm-lock.yaml, requirements.txt, Cargo.lock, package.json)
// omit embedded license metadata. Explicit license fields in the user's file ALWAYS win.
const KNOWN_ECOSYSTEM_LICENSES: Record<string, string> = {
  // JavaScript / TypeScript (npm / Yarn / pnpm)
  react: 'MIT',
  'react-dom': 'MIT',
  next: 'MIT',
  vue: 'MIT',
  svelte: 'MIT',
  express: 'MIT',
  fastify: 'MIT',
  koa: 'MIT',
  axios: 'MIT',
  lodash: 'MIT',
  zod: 'MIT',
  vite: 'MIT',
  vitest: 'MIT',
  jest: 'MIT',
  tailwindcss: 'MIT',
  '@tailwindcss/vite': 'MIT',
  '@vitejs/plugin-react': 'MIT',
  typescript: 'Apache-2.0',
  eslint: 'MIT',
  prettier: 'MIT',
  webpack: 'MIT',
  esbuild: 'MIT',
  tsx: 'MIT',
  dotenv: 'BSD-2-Clause',
  playwright: 'Apache-2.0',
  puppeteer: 'Apache-2.0',
  prisma: 'Apache-2.0',
  '@prisma/client': 'Apache-2.0',
  mongoose: 'MIT',
  sequelize: 'MIT',
  mysql2: 'MIT',
  pg: 'MIT',
  redis: 'MIT',
  ioredis: 'MIT',
  sharp: 'Apache-2.0',
  'lucide-react': 'ISC',
  motion: 'MIT',
  'framer-motion': 'MIT',
  'neo4j-driver': 'Apache-2.0',
  '@relate/relate-wasm': 'Apache-2.0',
  'date-fns': 'MIT',
  dayjs: 'MIT',
  chalk: 'MIT',
  commander: 'MIT',
  yargs: 'MIT',
  semver: 'ISC',
  uuid: 'MIT',
  cors: 'MIT',
  helmet: 'MIT',
  jsonwebtoken: 'MIT',
  bcrypt: 'MIT',
  bcryptjs: 'MIT',
  'socket.io': 'MIT',
  ws: 'MIT',
  graphql: 'MIT',
  rxjs: 'Apache-2.0',
  three: 'MIT',
  d3: 'ISC',
  recharts: 'MIT',
  'chart.js': 'MIT',
  pdfkit: 'MIT',
  'pdf-lib': 'MIT',
  'ag-grid-community': 'MIT',
  'handsontable': 'Proprietary',
  'fullcalendar-scheduler': 'GPL-3.0-only',
  'ffmpeg-static': 'GPL-3.0-only',
  // Python (PyPI / requirements.txt)
  fastapi: 'MIT',
  flask: 'BSD-3-Clause',
  django: 'BSD-3-Clause',
  requests: 'Apache-2.0',
  urllib3: 'MIT',
  httpx: 'BSD-3-Clause',
  aiohttp: 'Apache-2.0',
  numpy: 'BSD-3-Clause',
  pandas: 'BSD-3-Clause',
  scipy: 'BSD-3-Clause',
  pydantic: 'MIT',
  sqlalchemy: 'MIT',
  celery: 'BSD-3-Clause',
  uvicorn: 'BSD-3-Clause',
  gunicorn: 'MIT',
  pytest: 'MIT',
  pillow: 'MIT-CMU',
  torch: 'BSD-3-Clause',
  'scikit-learn': 'BSD-3-Clause',
  boto3: 'Apache-2.0',
  cryptography: 'Apache-2.0 OR BSD-3-Clause',
  jinja2: 'BSD-3-Clause',
  werkzeug: 'BSD-3-Clause',
  click: 'BSD-3-Clause',
  'python-dotenv': 'BSD-3-Clause',
  certifi: 'MPL-2.0',
  chardet: 'LGPL-2.1-only',
  psycopg2: 'LGPL-3.0-only',
  'psycopg2-binary': 'LGPL-3.0-only',
  mysqlclient: 'GPL-2.0-only',
  pymupdf: 'AGPL-3.0-only',
  fitz: 'AGPL-3.0-only',
  pyqt5: 'GPL-3.0-only',
  pyqt6: 'GPL-3.0-only',
  pyside6: 'LGPL-3.0-only',
  unidecode: 'GPL-2.0-or-later',
  // Rust (crates.io / Cargo.lock)
  tokio: 'MIT',
  serde: 'MIT OR Apache-2.0',
  serde_json: 'MIT OR Apache-2.0',
  reqwest: 'MIT OR Apache-2.0',
  axum: 'MIT',
  'actix-web': 'MIT OR Apache-2.0',
  clap: 'MIT OR Apache-2.0',
  anyhow: 'MIT OR Apache-2.0',
  thiserror: 'MIT OR Apache-2.0',
  tracing: 'MIT',
  hyper: 'MIT',
  rand: 'MIT OR Apache-2.0',
  regex: 'MIT OR Apache-2.0',
  chrono: 'MIT OR Apache-2.0',
  sqlx: 'MIT OR Apache-2.0',
  diesel: 'MIT OR Apache-2.0',
  openssl: 'Apache-2.0',
  ring: 'ISC',
  futures: 'MIT OR Apache-2.0',
  bytes: 'MIT',
  log: 'MIT OR Apache-2.0',
  env_logger: 'MIT OR Apache-2.0',
  rayon: 'MIT OR Apache-2.0',
  'mysql_async': 'MIT OR Apache-2.0',
  'ffmpeg-next': 'WTFPL',
  'gstreamer': 'MIT OR Apache-2.0',
  'r2d2': 'MIT OR Apache-2.0',
  mupdf: 'AGPL-3.0-only',
  'mupdf-sys': 'AGPL-3.0-only',
  ghostscript: 'AGPL-3.0-only',
  'poppler-rs': 'GPL-2.0-only',
  'readline-sys': 'GPL-3.0-only',
  gnureadline: 'GPL-3.0-only',
  'pdf-rs': 'MIT',
  pypdf: 'BSD-3-Clause',
  pymysql: 'MIT',
  weasyprint: 'BSD-3-Clause',
};

export function lookupOfflineCatalogLicense(packageName?: string): string | null {
  if (!packageName) return null;
  const normalized = packageName.trim().toLowerCase();
  if (!normalized) return null;
  if (KNOWN_ECOSYSTEM_LICENSES[normalized]) {
    return KNOWN_ECOSYSTEM_LICENSES[normalized];
  }
  if (EXTENDED_OFFLINE_SPDX_CATALOG[normalized]) {
    return EXTENDED_OFFLINE_SPDX_CATALOG[normalized];
  }
  const underscoreToDash = normalized.replace(/_/g, '-');
  if (KNOWN_ECOSYSTEM_LICENSES[underscoreToDash]) {
    return KNOWN_ECOSYSTEM_LICENSES[underscoreToDash];
  }
  if (EXTENDED_OFFLINE_SPDX_CATALOG[underscoreToDash]) {
    return EXTENDED_OFFLINE_SPDX_CATALOG[underscoreToDash];
  }
  return null;
}

function attachOfflineAdvisories(nodes: ParsedLibraryNode[], format: SupportedManifestFormat): void {
  for (const node of nodes) {
    if (node.isRoot) continue;
    const hit = lookupOfflineAdvisory(node.baseName, node.version, format);
    if (hit) {
      node.advisoryId = hit.osvId;
      node.advisoryCve = hit.cve;
      node.advisorySeverity = hit.severity;
      node.advisoryFixed = hit.fixed;
      node.advisorySummary = hit.summary;
    }
  }
}

export function classifyLicense(
  rawLicense?: string | null,
  packageName?: string
): {
  license: string;
  risk: LicenseRiskLevel;
  explanation: string;
} {
  const cleaned = String(rawLicense ?? '')
    .trim()
    .replace(/^\((.*)\)$/, '$1');

  if (!cleaned || cleaned.toLowerCase() === 'unknown' || cleaned === 'SEE LICENSE IN LICENSE') {
    const catalogLicense = lookupOfflineCatalogLicense(packageName);
    if (catalogLicense) {
      const classified = classifyLicense(catalogLicense);
      return {
        license: classified.license,
        risk: classified.risk,
        explanation: `${classified.explanation} (Matched locally from Meridian's offline SPDX catalog because this lockfile format omits license tags.)`,
      };
    }
    return {
      license: cleaned || 'Not listed',
      risk: 'unknown',
      explanation:
        'No clear license tag was declared in this project file. Double-check the library before commercial release.',
    };
  }

  // Dual-licensed with OR: if ANY safe permissive option exists, prefer the permissive option
  if (/\s+OR\s+/i.test(cleaned)) {
    const options = cleaned.split(/\s+OR\s+/i).map((part) => part.trim());
    for (const opt of options) {
      for (const pat of SAFE_LICENSE_PATTERNS) {
        if (pat.re.test(opt)) {
          return {
            license: cleaned,
            risk: 'safe',
            explanation: `Offers a commercial-safe option (${opt}), so you can use it under permissive terms.`,
          };
        }
      }
    }
  }

  // Note: check LGPL before GPL because "LGPL" contains "GPL" as a substring if not word-bounded
  for (const pat of REVIEW_LICENSE_PATTERNS) {
    if (pat.re.test(cleaned)) {
      return {
        license: cleaned,
        risk: 'review',
        explanation: pat.explanation,
      };
    }
  }

  for (const pat of STRICT_LICENSE_PATTERNS) {
    if (pat.re.test(cleaned)) {
      return {
        license: cleaned,
        risk: 'strict',
        explanation: pat.explanation,
      };
    }
  }

  for (const pat of SAFE_LICENSE_PATTERNS) {
    if (pat.re.test(cleaned)) {
      return {
        license: cleaned,
        risk: 'safe',
        explanation: pat.explanation,
      };
    }
  }

  return {
    license: cleaned,
    risk: 'review',
    explanation:
      'Custom or uncommon license wording. Review the terms before shipping in a private product.',
  };
}

export function getRiskLabel(risk: LicenseRiskLevel, isRoot = false): string {
  if (isRoot) return 'YourApp';
  if (risk === 'strict') return 'StrictLicense';
  if (risk === 'review') return 'ReviewLicense';
  if (risk === 'unknown') return 'UnlistedLicense';
  return 'SafeLibrary';
}

export function getFriendlyCategoryName(label: string): string {
  switch (label) {
    case 'YourApp':
      return 'Your App';
    case 'StrictLicense':
      return 'Strict License';
    case 'ReviewLicense':
      return 'Review License';
    case 'UnlistedLicense':
      return 'Unlisted License';
    case 'SafeLibrary':
      return 'Safe Library';
    default:
      return label;
  }
}

function makeNodeId(baseName: string, version: string, isRoot = false): string {
  const cleanName = baseName
    .toLowerCase()
    .replace(/[^a-z0-9@/_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const cleanVer = version.toLowerCase().replace(/[^a-z0-9._-]+/g, '');
  if (isRoot) return `app:${cleanName || 'my-project'}`;
  return `lib:${cleanName || 'library'}@${cleanVer || 'latest'}`;
}

function extractPackageNameFromLockPath(pkgPath: string): string {
  const marker = 'node_modules/';
  const idx = pkgPath.lastIndexOf(marker);
  if (idx === -1) return pkgPath;
  return pkgPath.slice(idx + marker.length);
}

/**
 * Resolves a dependency name from a given node_modules path in npm lockfile v2/v3,
 * walking up parent node_modules directories just like Node's module resolution algorithm.
 */
function resolveLockV3Path(
  packages: Record<string, Record<string, unknown>>,
  parentPath: string,
  depName: string
): string | null {
  let cursor = parentPath;
  while (true) {
    const candidate = cursor ? `${cursor}/node_modules/${depName}` : `node_modules/${depName}`;
    if (Object.prototype.hasOwnProperty.call(packages, candidate)) {
      return candidate;
    }
    if (!cursor) break;
    const lastIdx = cursor.lastIndexOf('node_modules/');
    if (lastIdx <= 0) {
      cursor = '';
    } else {
      cursor = cursor.slice(0, lastIdx).replace(/\/$/, '');
    }
  }
  return null;
}

function trimLargeGraph(
  nodes: ParsedLibraryNode[],
  edges: ParsedDependencyEdge[],
  maxCount: number
): { nodes: ParsedLibraryNode[]; edges: ParsedDependencyEdge[]; wasTrimmed: boolean } {
  if (nodes.length <= maxCount) {
    return { nodes, edges, wasTrimmed: false };
  }

  // Always preserve root, strict/review license nodes + their ancestor chains, duplicate versions, and shallow hubs
  const keepIds = new Set<string>();
  const parentsByChild = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const edge of edges) {
    const list = parentsByChild.get(edge.toId) ?? [];
    list.push(edge.fromId);
    parentsByChild.set(edge.toId, list);
    inDegree.set(edge.toId, (inDegree.get(edge.toId) ?? 0) + 1);
  }

  const versionsByBase = new Map<string, Set<string>>();
  for (const n of nodes) {
    if (n.isRoot) continue;
    const set = versionsByBase.get(n.baseName) ?? new Set<string>();
    set.add(n.version);
    versionsByBase.set(n.baseName, set);
  }

  const addWithAncestors = (startId: string) => {
    const queue = [startId];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (seen.has(curr)) continue;
      seen.add(curr);
      keepIds.add(curr);
      const parents = parentsByChild.get(curr) ?? [];
      for (const parent of parents) {
        if (!seen.has(parent)) queue.push(parent);
      }
    }
  };

  for (const n of nodes) {
    if (n.isRoot) keepIds.add(n.id);
    if (n.licenseRisk === 'strict' || n.licenseRisk === 'review' || Boolean(n.advisoryId)) {
      addWithAncestors(n.id);
    }
    if ((versionsByBase.get(n.baseName)?.size ?? 0) > 1) {
      addWithAncestors(n.id);
    }
  }

  // Fill remaining slots by priority: direct dependencies first, then high in-degree hubs, then shallow depth
  const remaining = nodes
    .filter((n) => !keepIds.has(n.id))
    .sort((a, b) => {
      if (a.isDirect !== b.isDirect) return a.isDirect ? -1 : 1;
      const degDiff = (inDegree.get(b.id) ?? 0) - (inDegree.get(a.id) ?? 0);
      if (degDiff !== 0) return degDiff;
      return a.depth - b.depth;
    });

  for (const n of remaining) {
    if (keepIds.size >= maxCount) break;
    keepIds.add(n.id);
  }

  const keptNodes = nodes.filter((n) => keepIds.has(n.id));
  const keptEdges = edges.filter((e) => keepIds.has(e.fromId) && keepIds.has(e.toId));

  return {
    nodes: keptNodes,
    edges: keptEdges,
    wasTrimmed: true,
  };
}

function parsePackageLockJson(
  raw: Record<string, unknown>,
  fileName?: string,
  maxPackages = MAX_GRAPH_PACKAGES
): ParsedProjectGraph {
  const warnings: string[] = [];
  const rootName =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : fileName?.replace(/\.json$/i, '') || 'Your Project';
  const rootVersion = typeof raw.version === 'string' ? raw.version : '1.0.0';

  const nodeMap = new Map<string, ParsedLibraryNode>();
  const edgeSet = new Set<string>();
  const edges: ParsedDependencyEdge[] = [];

  const addEdge = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const key = `${fromId}->${toId}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push({ fromId, toId, relation: 'DEPENDS_ON' });
    }
  };

  // Format 1: npm lockfileVersion 2 or 3 ("packages" map)
  if (raw.packages && typeof raw.packages === 'object' && !Array.isArray(raw.packages)) {
    const packages = raw.packages as Record<string, Record<string, unknown>>;
    const rootEntry = packages[''] ?? {};
    const rootLicenseInfo = classifyLicense(
      typeof rootEntry.license === 'string' ? rootEntry.license : 'MIT'
    );
    const rootId = makeNodeId(rootName, rootVersion, true);
    nodeMap.set(rootId, {
      id: rootId,
      baseName: rootName,
      version: rootVersion,
      displayName: rootName,
      license: rootLicenseInfo.license,
      licenseRisk: rootLicenseInfo.risk,
      licenseExplanation: rootLicenseInfo.explanation,
      isRoot: true,
      isDirect: false,
      depth: 0,
      devOnly: false,
    });

    const idByLockPath = new Map<string, string>();
    idByLockPath.set('', rootId);

    const directNames = new Set<string>([
      ...Object.keys((rootEntry.dependencies as Record<string, unknown>) ?? {}),
      ...Object.keys((rootEntry.optionalDependencies as Record<string, unknown>) ?? {}),
      ...Object.keys((rootEntry.devDependencies as Record<string, unknown>) ?? {}),
    ]);

    for (const [pkgPath, entry] of Object.entries(packages)) {
      if (!pkgPath || !entry || typeof entry !== 'object') continue;
      const baseName =
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim()
          : extractPackageNameFromLockPath(pkgPath);
      const version = typeof entry.version === 'string' ? entry.version : '0.0.0';
      const id = makeNodeId(baseName, version, false);
      idByLockPath.set(pkgPath, id);

      if (!nodeMap.has(id)) {
        const lic = classifyLicense(
          typeof entry.license === 'string' ? entry.license : undefined,
          baseName
        );
        nodeMap.set(id, {
          id,
          baseName,
          version,
          displayName: `${baseName} ${version}`,
          license: lic.license,
          licenseRisk: lic.risk,
          licenseExplanation: lic.explanation,
          isRoot: false,
          isDirect: directNames.has(baseName),
          depth: directNames.has(baseName) ? 1 : 99,
          devOnly: Boolean(entry.dev),
        });
      }
    }

    // Build real transitive dependency edges
    for (const [pkgPath, entry] of Object.entries(packages)) {
      if (!entry || typeof entry !== 'object') continue;
      const parentId = idByLockPath.get(pkgPath);
      if (!parentId) continue;

      const depBuckets = [
        entry.dependencies,
        entry.optionalDependencies,
        pkgPath === '' ? entry.devDependencies : undefined,
      ];
      for (const bucket of depBuckets) {
        if (!bucket || typeof bucket !== 'object') continue;
        for (const depName of Object.keys(bucket as Record<string, unknown>)) {
          const resolvedPath = resolveLockV3Path(packages, pkgPath, depName);
          if (resolvedPath) {
            const childId = idByLockPath.get(resolvedPath);
            if (childId) addEdge(parentId, childId);
          }
        }
      }
    }

    // Compute accurate BFS depth from project root
    const adj = new Map<string, string[]>();
    for (const e of edges) {
      const list = adj.get(e.fromId) ?? [];
      list.push(e.toId);
      adj.set(e.fromId, list);
    }
    const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
    const visited = new Set<string>([rootId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const node = nodeMap.get(cur.id);
      if (node) {
        node.depth = cur.depth;
        if (cur.depth === 1) node.isDirect = true;
      }
      for (const nextId of adj.get(cur.id) ?? []) {
        if (!visited.has(nextId)) {
          visited.add(nextId);
          queue.push({ id: nextId, depth: cur.depth + 1 });
        }
      }
    }
  } else if (raw.dependencies && typeof raw.dependencies === 'object') {
    // Format 2: npm lockfileVersion 1 ("dependencies" nested tree)
    const rootId = makeNodeId(rootName, rootVersion, true);
    nodeMap.set(rootId, {
      id: rootId,
      baseName: rootName,
      version: rootVersion,
      displayName: rootName,
      license: 'MIT',
      licenseRisk: 'safe',
      licenseExplanation: 'Your main application entry point.',
      isRoot: true,
      isDirect: false,
      depth: 0,
      devOnly: false,
    });

    const topDeps = raw.dependencies as Record<string, Record<string, unknown>>;
    const registerTree = (
      parentId: string,
      depsObj: Record<string, Record<string, unknown>>,
      depth: number
    ) => {
      for (const [depName, meta] of Object.entries(depsObj)) {
        if (!meta || typeof meta !== 'object') continue;
        const version = typeof meta.version === 'string' ? meta.version : '0.0.0';
        const id = makeNodeId(depName, version, false);
        if (!nodeMap.has(id)) {
          const lic = classifyLicense(
            typeof meta.license === 'string' ? meta.license : undefined
          );
          nodeMap.set(id, {
            id,
            baseName: depName,
            version,
            displayName: `${depName} ${version}`,
            license: lic.license,
            licenseRisk: lic.risk,
            licenseExplanation: lic.explanation,
            isRoot: false,
            isDirect: depth === 1,
            depth,
            devOnly: Boolean(meta.dev),
          });
        }
        addEdge(parentId, id);

        if (meta.requires && typeof meta.requires === 'object') {
          for (const reqName of Object.keys(meta.requires as Record<string, unknown>)) {
            const nestedDeps = meta.dependencies as
              | Record<string, Record<string, unknown>>
              | undefined;
            const resolved = nestedDeps?.[reqName] ?? topDeps[reqName];
            if (resolved && typeof resolved === 'object') {
              const reqVer = typeof resolved.version === 'string' ? resolved.version : '0.0.0';
              const reqId = makeNodeId(reqName, reqVer, false);
              if (!nodeMap.has(reqId)) {
                const lic = classifyLicense(
                  typeof resolved.license === 'string' ? resolved.license : undefined
                );
                nodeMap.set(reqId, {
                  id: reqId,
                  baseName: reqName,
                  version: reqVer,
                  displayName: `${reqName} ${reqVer}`,
                  license: lic.license,
                  licenseRisk: lic.risk,
                  licenseExplanation: lic.explanation,
                  isRoot: false,
                  isDirect: false,
                  depth: depth + 1,
                  devOnly: Boolean(resolved.dev),
                });
              }
              addEdge(id, reqId);
            }
          }
        }

        if (meta.dependencies && typeof meta.dependencies === 'object') {
          registerTree(
            id,
            meta.dependencies as Record<string, Record<string, unknown>>,
            depth + 1
          );
        }
      }
    };

    registerTree(rootId, topDeps, 1);
  }

  const allNodes = Array.from(nodeMap.values());
  attachOfflineAdvisories(allNodes, 'package-lock');
  const totalDiscoveredPackages = Math.max(0, allNodes.length - 1);
  const trimmed = trimLargeGraph(allNodes, edges, maxPackages);
  if (trimmed.wasTrimmed) {
    warnings.push(
      `Your file contained ${totalDiscoveredPackages} libraries. Meridian prioritized the ${trimmed.nodes.length - 1} most important ones — keeping every license risk, duplicate version, and major hub so the map stays fast and easy to read.`
    );
  }

  return {
    projectName: rootName,
    format: 'package-lock',
    formatLabel: 'JavaScript Project Lockfile',
    nodes: trimmed.nodes,
    edges: trimmed.edges,
    totalDiscoveredPackages,
    wasTrimmed: trimmed.wasTrimmed,
    warnings,
  };
}

function parsePackageJson(raw: Record<string, unknown>, fileName?: string): ParsedProjectGraph {
  const rootName =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : fileName?.replace(/\.json$/i, '') || 'Your Project';
  const rootVersion = typeof raw.version === 'string' ? raw.version : '1.0.0';
  const rootLic = classifyLicense(typeof raw.license === 'string' ? raw.license : 'MIT');
  const rootId = makeNodeId(rootName, rootVersion, true);

  const nodes: ParsedLibraryNode[] = [
    {
      id: rootId,
      baseName: rootName,
      version: rootVersion,
      displayName: rootName,
      license: rootLic.license,
      licenseRisk: rootLic.risk,
      licenseExplanation: rootLic.explanation,
      isRoot: true,
      isDirect: false,
      depth: 0,
      devOnly: false,
    },
  ];
  const edges: ParsedDependencyEdge[] = [];
  const seen = new Set<string>([rootId]);

  const addBucket = (bucket: unknown, devOnly: boolean) => {
    if (!bucket || typeof bucket !== 'object') return;
    for (const [depName, rawVer] of Object.entries(bucket as Record<string, unknown>)) {
      const version = String(rawVer ?? 'latest').replace(/^[\^~>=<\s]+/, '') || 'latest';
      const id = makeNodeId(depName, version, false);
      if (!seen.has(id)) {
        seen.add(id);
        const lic = classifyLicense(undefined, depName);
        nodes.push({
          id,
          baseName: depName,
          version,
          displayName: `${depName} ${version}`,
          license: lic.license,
          licenseRisk: lic.risk,
          licenseExplanation: lic.explanation,
          isRoot: false,
          isDirect: true,
          depth: 1,
          devOnly,
        });
      }
      edges.push({ fromId: rootId, toId: id, relation: 'DEPENDS_ON' });
    }
  };

  addBucket(raw.dependencies, false);
  addBucket(raw.peerDependencies, false);
  addBucket(raw.devDependencies, true);

  attachOfflineAdvisories(nodes, 'package-json');

  return {
    projectName: rootName,
    format: 'package-json',
    formatLabel: 'JavaScript Package List',
    nodes,
    edges,
    totalDiscoveredPackages: Math.max(0, nodes.length - 1),
    wasTrimmed: false,
    warnings: [
      'A package.json file lists only top-level libraries. For full hidden multi-layer chains and license tags, drop a package-lock.json file.',
    ],
  };
}

function parseRequirementsTxt(text: string, fileName?: string): ParsedProjectGraph {
  const rootName = fileName?.replace(/\.txt$/i, '') || 'Python Project';
  const rootId = makeNodeId(rootName, '1.0', true);
  const nodes: ParsedLibraryNode[] = [
    {
      id: rootId,
      baseName: rootName,
      version: '1.0',
      displayName: rootName,
      license: 'MIT',
      licenseRisk: 'safe',
      licenseExplanation: 'Your Python project entry point.',
      isRoot: true,
      isDirect: false,
      depth: 0,
      devOnly: false,
    },
  ];
  const edges: ParsedDependencyEdge[] = [];
  const seen = new Set<string>([rootId]);

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const hashIdx = rawLine.indexOf('#');
    const line = (hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine).trim();
    const comment = hashIdx >= 0 ? rawLine.slice(hashIdx + 1).trim() : '';
    if (!line || line.startsWith('-')) continue;
    const match = line.match(/^([A-Za-z0-9._-]+)(?:\[[^\]]+\])?\s*(?:[=<>!~]+\s*([A-Za-z0-9._*-]+))?/);
    if (!match) continue;
    const baseName = match[1];
    const version = match[2] || 'latest';
    const id = makeNodeId(baseName, version, false);
    if (!seen.has(id)) {
      seen.add(id);
      const licCommentMatch = comment.match(/(?:license\s*:\s*)?([A-Za-z0-9.-]+(?:\s+OR\s+[A-Za-z0-9.-]+)?)/i);
      const inferredRaw =
        licCommentMatch && /\b(MIT|ISC|APACHE|BSD|GPL|AGPL|LGPL|MPL|SSPL|EPL|CDDL|EUPL|UNLICENSED|PROPRIETARY|CC0|0BSD|BUSL|BSL)\b/i.test(comment)
          ? comment.replace(/^license\s*:\s*/i, '').trim()
          : undefined;
      const lic = classifyLicense(inferredRaw, baseName);
      nodes.push({
        id,
        baseName,
        version,
        displayName: version === 'latest' ? baseName : `${baseName} ${version}`,
        license: lic.license,
        licenseRisk: lic.risk,
        licenseExplanation: lic.explanation,
        isRoot: false,
        isDirect: true,
        depth: 1,
        devOnly: false,
      });
      edges.push({ fromId: rootId, toId: id, relation: 'DEPENDS_ON' });
    }
  }

  attachOfflineAdvisories(nodes, 'requirements-txt');

  return {
    projectName: rootName,
    format: 'requirements-txt',
    formatLabel: 'Python Requirements File',
    nodes,
    edges,
    totalDiscoveredPackages: Math.max(0, nodes.length - 1),
    wasTrimmed: false,
    warnings: [],
  };
}

function parseCargoLock(
  text: string,
  fileName?: string,
  maxPackages = MAX_GRAPH_PACKAGES
): ParsedProjectGraph {
  const blocks = text.split(/\[\[package\]\]/).slice(1);
  const entries: Array<{ name: string; version: string; deps: string[]; license?: string }> = [];

  for (const block of blocks) {
    const nameMatch = block.match(/^\s*name\s*=\s*"([^"]+)"/m);
    const verMatch = block.match(/^\s*version\s*=\s*"([^"]+)"/m);
    const licMatch = block.match(/^\s*license\s*=\s*"([^"]+)"/m);
    if (!nameMatch) continue;
    const depsBlock = block.match(/dependencies\s*=\s*\[([\s\S]*?)\]/m);
    const deps: string[] = [];
    if (depsBlock) {
      const depStrings = depsBlock[1].matchAll(/"([^"]+)"/g);
      for (const m of depStrings) {
        deps.push(m[1]);
      }
    }
    entries.push({
      name: nameMatch[1],
      version: verMatch ? verMatch[1] : '0.0.0',
      deps,
      license: licMatch ? licMatch[1] : undefined,
    });
  }

  const referenced = new Set<string>();
  for (const e of entries) {
    for (const d of e.deps) {
      referenced.add(d.split(/\s+/)[0]);
    }
  }
  const rootEntry =
    entries.find((e) => !referenced.has(e.name)) ??
    entries[0] ?? {
      name: fileName?.replace(/\.lock$/i, '') || 'Rust Project',
      version: '1.0.0',
      deps: [],
    };

  const nodeMap = new Map<string, ParsedLibraryNode>();
  const edges: ParsedDependencyEdge[] = [];
  const edgeSet = new Set<string>();

  for (const e of entries) {
    const isRoot = e.name === rootEntry.name && e.version === rootEntry.version;
    const id = makeNodeId(e.name, e.version, isRoot);
    const lic = classifyLicense(isRoot ? e.license || 'MIT' : e.license, isRoot ? undefined : e.name);
    nodeMap.set(id, {
      id,
      baseName: e.name,
      version: e.version,
      displayName: isRoot ? e.name : `${e.name} ${e.version}`,
      license: lic.license,
      licenseRisk: lic.risk,
      licenseExplanation: lic.explanation,
      isRoot,
      isDirect: false,
      depth: isRoot ? 0 : 99,
      devOnly: false,
    });
  }

  const byBaseName = new Map<string, ParsedLibraryNode[]>();
  for (const n of nodeMap.values()) {
    const list = byBaseName.get(n.baseName) ?? [];
    list.push(n);
    byBaseName.set(n.baseName, list);
  }

  for (const e of entries) {
    const isRoot = e.name === rootEntry.name && e.version === rootEntry.version;
    const fromId = makeNodeId(e.name, e.version, isRoot);
    for (const depSpec of e.deps) {
      const parts = depSpec.trim().split(/\s+/);
      const depName = parts[0];
      const depVer = parts[1];
      const candidates = byBaseName.get(depName) ?? [];
      const target =
        (depVer ? candidates.find((c) => c.version === depVer) : candidates[0]) ?? candidates[0];
      if (target && target.id !== fromId) {
        const key = `${fromId}->${target.id}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ fromId, toId: target.id, relation: 'DEPENDS_ON' });
        }
      }
    }
  }

  // Compute accurate BFS depth from the Cargo root crate (connect orphan workspace roots to root too)
  const rootId = makeNodeId(rootEntry.name, rootEntry.version, true);
  const incomingCargo = new Set<string>();
  const adjCargo = new Map<string, string[]>();
  for (const e of edges) {
    incomingCargo.add(e.toId);
    const list = adjCargo.get(e.fromId) ?? [];
    list.push(e.toId);
    adjCargo.set(e.fromId, list);
  }
  // In multi-crate workspaces (like relatedb/relate), connect other unreferenced workspace members under root
  for (const n of nodeMap.values()) {
    if (!n.isRoot && !incomingCargo.has(n.id)) {
      const key = `${rootId}->${n.id}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push({ fromId: rootId, toId: n.id, relation: 'DEPENDS_ON' });
        const list = adjCargo.get(rootId) ?? [];
        list.push(n.id);
        adjCargo.set(rootId, list);
      }
    }
  }
  const cargoQueue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
  const cargoVisited = new Set<string>([rootId]);
  while (cargoQueue.length > 0) {
    const cur = cargoQueue.shift()!;
    const node = nodeMap.get(cur.id);
    if (node) {
      node.depth = cur.depth;
      if (cur.depth === 1) node.isDirect = true;
    }
    for (const nextId of adjCargo.get(cur.id) ?? []) {
      if (!cargoVisited.has(nextId)) {
        cargoVisited.add(nextId);
        cargoQueue.push({ id: nextId, depth: cur.depth + 1 });
      }
    }
  }

  const allNodes = Array.from(nodeMap.values());
  attachOfflineAdvisories(allNodes, 'cargo-lock');
  const trimmed = trimLargeGraph(allNodes, edges, maxPackages);

  return {
    projectName: rootEntry.name,
    format: 'cargo-lock',
    formatLabel: 'Rust Project Lockfile',
    nodes: trimmed.nodes,
    edges: trimmed.edges,
    totalDiscoveredPackages: Math.max(0, allNodes.length - 1),
    wasTrimmed: trimmed.wasTrimmed,
    warnings: trimmed.wasTrimmed
      ? [
          `Shown ${trimmed.nodes.length - 1} priority libraries out of ${allNodes.length - 1} total so the map stays responsive.`,
        ]
      : [],
  };
}

/**
 * Parses a friendly plain-text list or arrow chain so anyone can type or paste
 * library chains like:
 *   My Storefront -> Payment Tool -> PDF Export (GPL-3.0)
 *   My Storefront -> Analytics Helper (MIT)
 */
function parsePlainList(text: string, fileName?: string): ParsedProjectGraph {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const nodeMap = new Map<string, ParsedLibraryNode>();
  const edges: ParsedDependencyEdge[] = [];
  const edgeSet = new Set<string>();

  let rootId: string | null = null;
  let rootName = fileName?.replace(/\.[^.]+$/, '') || 'Your Project';

  const parseToken = (rawToken: string, isFirstRoot: boolean): ParsedLibraryNode => {
    let token = rawToken.trim();
    let licenseRaw: string | undefined;
    const parenMatch = token.match(/\(([^)]+)\)\s*$/);
    if (parenMatch) {
      licenseRaw = parenMatch[1].trim();
      token = token.slice(0, parenMatch.index).trim();
    }
    let version = '1.0.0';
    const atIdx = token.lastIndexOf('@');
    if (atIdx > 0) {
      version = token.slice(atIdx + 1).trim() || '1.0.0';
      token = token.slice(0, atIdx).trim();
    }
    const baseName = token || 'Library';

    // Reuse the main project root whenever subsequent lines repeat the same app name
    if (!isFirstRoot && rootId && baseName.toLowerCase() === rootName.toLowerCase()) {
      const rootNode = nodeMap.get(rootId);
      if (rootNode) return rootNode;
    }

    const id = makeNodeId(baseName, version, isFirstRoot);
    const existing = nodeMap.get(id);
    if (existing) {
      if (licenseRaw && existing.licenseRisk === 'unknown') {
        const upgraded = classifyLicense(licenseRaw);
        existing.license = upgraded.license;
        existing.licenseRisk = upgraded.risk;
        existing.licenseExplanation = upgraded.explanation;
      }
      return existing;
    }

    const lic = classifyLicense(licenseRaw ?? (isFirstRoot ? 'MIT' : undefined));
    const created: ParsedLibraryNode = {
      id,
      baseName,
      version,
      displayName: version === '1.0.0' || isFirstRoot ? baseName : `${baseName} ${version}`,
      license: lic.license,
      licenseRisk: lic.risk,
      licenseExplanation: lic.explanation,
      isRoot: isFirstRoot,
      isDirect: false,
      depth: isFirstRoot ? 0 : 1,
      devOnly: false,
    };
    nodeMap.set(id, created);
    return created;
  };

  for (const line of lines) {
    if (/->|→/.test(line)) {
      const parts = line
        .split(/->|→/)
        .map((p) => p.trim())
        .filter(Boolean);
      let prev: ParsedLibraryNode | null = null;
      parts.forEach((part, idx) => {
        const isRoot = rootId === null && idx === 0;
        const node = parseToken(part, isRoot);
        if (isRoot) {
          rootId = node.id;
          rootName = node.baseName;
        }
        if (prev && prev.id !== node.id) {
          const key = `${prev.id}->${node.id}`;
          if (!edgeSet.has(key)) {
            edgeSet.add(key);
            edges.push({ fromId: prev.id, toId: node.id, relation: 'DEPENDS_ON' });
          }
        }
        prev = node;
      });
    } else {
      if (!rootId) {
        const root = parseToken(rootName, true);
        rootId = root.id;
      }
      const node = parseToken(line, false);
      if (node.id !== rootId) {
        const key = `${rootId}->${node.id}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ fromId: rootId, toId: node.id, relation: 'DEPENDS_ON' });
        }
      }
    }
  }

  return {
    projectName: rootName,
    format: 'plain-list',
    formatLabel: 'Library List',
    nodes: Array.from(nodeMap.values()),
    edges,
    totalDiscoveredPackages: Math.max(0, nodeMap.size - 1),
    wasTrimmed: false,
    warnings: [],
  };
}

/**
 * Parses classic Yarn v1 and Yarn Berry lockfiles into a connected dependency graph.
 */
function parseYarnLock(
  text: string,
  fileName?: string,
  maxPackages = MAX_GRAPH_PACKAGES
): ParsedProjectGraph {
  const projectName = fileName?.replace(/\.lock$/i, '') || 'Yarn Project';
  const rootId = makeNodeId(projectName, '1.0.0', true);
  const nodeMap = new Map<string, ParsedLibraryNode>();
  nodeMap.set(rootId, {
    id: rootId,
    baseName: projectName,
    version: '1.0.0',
    displayName: projectName,
    license: 'MIT',
    licenseRisk: 'safe',
    licenseExplanation: 'Your main application entry point.',
    isRoot: true,
    isDirect: false,
    depth: 0,
    devOnly: false,
  });

  interface YarnBlock {
    specifiers: string[];
    baseName: string;
    version: string;
    deps: Array<{ name: string; range: string }>;
  }

  const blocks: YarnBlock[] = [];
  let current: YarnBlock | null = null;
  let inDeps = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Header line (unindented and ends with ':')
    if (!/^\s/.test(rawLine) && trimmed.endsWith(':')) {
      const header = trimmed.slice(0, -1).trim();
      if (header === '__metadata') {
        current = null;
        inDeps = false;
        continue;
      }
      const specs = header
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      const firstSpec = specs[0] ?? '';
      const cleanSpec = firstSpec.replace(/@npm:/g, '@');
      const atIdx = cleanSpec.lastIndexOf('@');
      const baseName = atIdx > 0 ? cleanSpec.slice(0, atIdx) : cleanSpec;
      current = { specifiers: specs, baseName, version: '0.0.0', deps: [] };
      blocks.push(current);
      inDeps = false;
      continue;
    }

    if (!current) continue;

    const indent = rawLine.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= 2) {
      inDeps = false;
      const verMatch = trimmed.match(/^version:?\s+["']?([^"'\s]+)["']?/);
      if (verMatch) {
        current.version = verMatch[1];
      } else if (/^(dependencies|optionalDependencies):?$/.test(trimmed)) {
        inDeps = true;
      }
    } else if (inDeps) {
      const depMatch = trimmed.match(/^["']?(@?[^"':\s]+)["']?:?\s+["']?([^"']+)["']?$/);
      if (depMatch) {
        current.deps.push({ name: depMatch[1], range: depMatch[2].trim() });
      }
    }
  }

  const idBySpec = new Map<string, string>();
  const idByBase = new Map<string, string>();
  const hasIncoming = new Set<string>();

  for (const b of blocks) {
    if (!b.baseName) continue;
    const id = makeNodeId(b.baseName, b.version, false);
    if (!nodeMap.has(id)) {
      const lic = classifyLicense(undefined, b.baseName);
      nodeMap.set(id, {
        id,
        baseName: b.baseName,
        version: b.version,
        displayName: `${b.baseName} ${b.version}`,
        license: lic.license,
        licenseRisk: lic.risk,
        licenseExplanation: lic.explanation,
        isRoot: false,
        isDirect: false,
        depth: 99,
        devOnly: false,
      });
    }
    for (const s of b.specifiers) {
      idBySpec.set(s.replace(/@npm:/g, '@'), id);
    }
    if (!idByBase.has(b.baseName)) {
      idByBase.set(b.baseName, id);
    }
  }

  const edges: ParsedDependencyEdge[] = [];
  const edgeSet = new Set<string>();
  const addEdge = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const key = `${fromId}->${toId}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push({ fromId, toId, relation: 'DEPENDS_ON' });
    hasIncoming.add(toId);
  };

  for (const b of blocks) {
    const fromId = makeNodeId(b.baseName, b.version, false);
    for (const dep of b.deps) {
      const exactKey = `${dep.name}@${dep.range}`;
      const toId = idBySpec.get(exactKey) ?? idByBase.get(dep.name);
      if (toId) addEdge(fromId, toId);
    }
  }

  // Connect top-level roots (packages with no incoming edge) directly to the project root
  for (const node of nodeMap.values()) {
    if (!node.isRoot && !hasIncoming.has(node.id)) {
      node.isDirect = true;
      node.depth = 1;
      addEdge(rootId, node.id);
    }
  }

  const allNodes = Array.from(nodeMap.values());
  attachOfflineAdvisories(allNodes, 'yarn-lock');
  const trimmed = trimLargeGraph(allNodes, edges, maxPackages);

  return {
    projectName,
    format: 'yarn-lock',
    formatLabel: 'Yarn Lockfile',
    nodes: trimmed.nodes,
    edges: trimmed.edges,
    totalDiscoveredPackages: Math.max(0, allNodes.length - 1),
    wasTrimmed: trimmed.wasTrimmed,
    warnings: [
      'Yarn lockfiles do not store license names inside the lockfile itself, so licenses show as Not listed unless added manually.',
      ...(trimmed.wasTrimmed
        ? [
            `Shown ${trimmed.nodes.length - 1} priority libraries out of ${allNodes.length - 1} total so the map stays responsive.`,
          ]
        : []),
    ],
  };
}

/**
 * Parses pnpm-lock.yaml (v6 & v9) into a connected dependency graph.
 */
function parsePnpmLock(
  text: string,
  fileName?: string,
  maxPackages = MAX_GRAPH_PACKAGES
): ParsedProjectGraph {
  const projectName = fileName?.replace(/\.ya?ml$/i, '') || 'pnpm Project';
  const rootId = makeNodeId(projectName, '1.0.0', true);
  const nodeMap = new Map<string, ParsedLibraryNode>();
  nodeMap.set(rootId, {
    id: rootId,
    baseName: projectName,
    version: '1.0.0',
    displayName: projectName,
    license: 'MIT',
    licenseRisk: 'safe',
    licenseExplanation: 'Your main application entry point.',
    isRoot: true,
    isDirect: false,
    depth: 0,
    devOnly: false,
  });

  const directDeps = new Set<string>();
  const pkgEntries = new Map<string, { baseName: string; version: string; deps: Array<{ name: string; ver: string }> }>();

  let section: 'none' | 'importers' | 'packages' | 'snapshots' = 'none';
  let currentPkgKey: string | null = null;
  let inPkgDeps = false;
  let inRootDeps = false;

  const parsePkgKey = (rawKey: string): { baseName: string; version: string } | null => {
    const clean = rawKey.trim().replace(/^['"]|['"]$/g, '').replace(/^\//, '').replace(/\([^)]*\)$/, '');
    if (!clean) return null;
    const atIdx = clean.lastIndexOf('@');
    if (atIdx > 0) {
      return { baseName: clean.slice(0, atIdx), version: clean.slice(atIdx + 1) };
    }
    const slashIdx = clean.lastIndexOf('/');
    if (slashIdx > 0) {
      return { baseName: clean.slice(0, slashIdx), version: clean.slice(slashIdx + 1) };
    }
    return null;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = rawLine.match(/^(\s*)/)?.[1].length ?? 0;

    if (indent === 0 && trimmed.endsWith(':')) {
      const key = trimmed.slice(0, -1);
      section =
        key === 'importers' || key === 'dependencies' || key === 'devDependencies'
          ? 'importers'
          : key === 'packages'
          ? 'packages'
          : key === 'snapshots'
          ? 'snapshots'
          : 'none';
      currentPkgKey = null;
      inPkgDeps = false;
      inRootDeps = key === 'dependencies' || key === 'devDependencies';
      continue;
    }

    if (section === 'importers') {
      if (/^(dependencies|devDependencies|optionalDependencies):$/.test(trimmed)) {
        inRootDeps = true;
        continue;
      }
      if (inRootDeps && indent >= 2 && indent <= 6 && !trimmed.startsWith('specifier:') && !trimmed.startsWith('version:')) {
        const depName = trimmed.split(':')[0].trim().replace(/^['"]|['"]$/g, '');
        if (depName && depName !== '.') directDeps.add(depName);
      }
    }

    if (section === 'packages' || section === 'snapshots') {
      if (indent === 2 && (trimmed.endsWith(':') || /:\s*\{\s*\}$/.test(trimmed))) {
        const key = trimmed.replace(/:\s*(\{\s*\})?$/, '');
        const parsed = parsePkgKey(key);
        if (parsed) {
          const mapKey = `${parsed.baseName}@${parsed.version}`;
          if (!pkgEntries.has(mapKey)) {
            pkgEntries.set(mapKey, { baseName: parsed.baseName, version: parsed.version, deps: [] });
          }
          currentPkgKey = mapKey;
        } else {
          currentPkgKey = null;
        }
        inPkgDeps = false;
      } else if (currentPkgKey && indent === 4) {
        inPkgDeps = /^(dependencies|optionalDependencies):$/.test(trimmed);
      } else if (currentPkgKey && inPkgDeps && indent >= 6) {
        const m = trimmed.match(/^['"]?(@?[^'":\s]+)['"]?:\s*['"]?([^'"]+)['"]?$/);
        if (m) {
          const ver = m[2].trim().replace(/\([^)]*\)$/, '');
          pkgEntries.get(currentPkgKey)?.deps.push({ name: m[1], ver });
        }
      }
    }
  }

  const byBase = new Map<string, string>();
  for (const entry of pkgEntries.values()) {
    const id = makeNodeId(entry.baseName, entry.version, false);
    if (!nodeMap.has(id)) {
      const lic = classifyLicense(undefined, entry.baseName);
      nodeMap.set(id, {
        id,
        baseName: entry.baseName,
        version: entry.version,
        displayName: `${entry.baseName} ${entry.version}`,
        license: lic.license,
        licenseRisk: lic.risk,
        licenseExplanation: lic.explanation,
        isRoot: false,
        isDirect: directDeps.has(entry.baseName),
        depth: directDeps.has(entry.baseName) ? 1 : 99,
        devOnly: false,
      });
    }
    if (!byBase.has(entry.baseName)) byBase.set(entry.baseName, id);
  }

  const edges: ParsedDependencyEdge[] = [];
  const edgeSet = new Set<string>();
  const addEdge = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const key = `${fromId}->${toId}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push({ fromId, toId, relation: 'DEPENDS_ON' });
  };

  for (const name of directDeps) {
    const toId = byBase.get(name);
    if (toId) addEdge(rootId, toId);
  }

  for (const entry of pkgEntries.values()) {
    const fromId = makeNodeId(entry.baseName, entry.version, false);
    for (const dep of entry.deps) {
      const exactId = makeNodeId(dep.name, dep.ver, false);
      const toId = nodeMap.has(exactId) ? exactId : byBase.get(dep.name);
      if (toId) addEdge(fromId, toId);
    }
  }

  const allNodes = Array.from(nodeMap.values());
  attachOfflineAdvisories(allNodes, 'pnpm-lock');
  const trimmed = trimLargeGraph(allNodes, edges, maxPackages);

  return {
    projectName,
    format: 'pnpm-lock',
    formatLabel: 'pnpm Lockfile',
    nodes: trimmed.nodes,
    edges: trimmed.edges,
    totalDiscoveredPackages: Math.max(0, allNodes.length - 1),
    wasTrimmed: trimmed.wasTrimmed,
    warnings: [
      'pnpm lockfiles do not store license names inside the lockfile itself, so licenses show as Not listed unless added manually.',
      ...(trimmed.wasTrimmed
        ? [
            `Shown ${trimmed.nodes.length - 1} priority libraries out of ${allNodes.length - 1} total so the map stays responsive.`,
          ]
        : []),
    ],
  };
}

/**
 * Optional realistic storefront lockfile for 1-click exploration (never auto-loaded on startup).
 * Showcases all 4 real Relate graph findings: a 4-layer hidden GPL-3.0 trap, an LGPL review license,
 * duplicate versions of lodash, a shared weak-spot hub, and a 3-library circular loop.
 */
export const REALISTIC_SAMPLE_LOCKFILE = JSON.stringify(
  {
    name: 'northstar-storefront',
    version: '2.4.0',
    lockfileVersion: 3,
    packages: {
      '': {
        name: 'northstar-storefront',
        version: '2.4.0',
        license: 'MIT',
        dependencies: {
          'checkout-kit': '^3.2.0',
          'analytics-sdk': '^1.8.0',
          'cart-rules': '^2.0.0',
          'media-preview': '^1.4.0',
          lodash: '^4.17.21',
        },
      },
      'node_modules/checkout-kit': {
        version: '3.2.1',
        license: 'MIT',
        dependencies: {
          'invoice-builder': '^2.1.0',
          'shared-crypto': '^4.0.2',
          lodash: '^4.17.21',
        },
      },
      'node_modules/invoice-builder': {
        version: '2.1.4',
        license: 'Apache-2.0',
        dependencies: {
          'document-layout': '^1.3.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/document-layout': {
        version: '1.3.2',
        license: 'MIT',
        dependencies: {
          'legacy-pdf-core': '^0.9.4',
        },
      },
      'node_modules/legacy-pdf-core': {
        version: '0.9.4',
        license: 'GPL-3.0-only',
      },
      'node_modules/media-preview': {
        version: '1.4.0',
        license: 'MIT',
        dependencies: {
          'codec-wrapper': '^2.5.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/codec-wrapper': {
        version: '2.5.1',
        license: 'LGPL-3.0-or-later',
      },
      'node_modules/analytics-sdk': {
        version: '1.8.3',
        license: 'ISC',
        dependencies: {
          'shared-crypto': '^4.0.2',
          lodash: '^3.10.1',
        },
      },
      'node_modules/cart-rules': {
        version: '2.0.0',
        license: 'MIT',
        dependencies: {
          'promo-engine': '^1.1.0',
          'shared-crypto': '^4.0.2',
        },
      },
      'node_modules/promo-engine': {
        version: '1.1.0',
        license: 'MIT',
        dependencies: {
          'tax-helper': '^1.0.4',
        },
      },
      'node_modules/tax-helper': {
        version: '1.0.4',
        license: 'MIT',
        dependencies: {
          'cart-rules': '^2.0.0',
        },
      },
      'node_modules/shared-crypto': {
        version: '4.0.2',
        license: 'MIT',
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
  },
  null,
  2
);

const MAX_MANIFEST_CHARS = 15 * 1024 * 1024;
const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeParseJsonObject(text: string): unknown {
  return JSON.parse(text, (key, value) => {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      return undefined;
    }
    return value;
  });
}

export interface ParseManifestOptions {
  maxPackages?: number;
}

/**
 * Main entry point: detects and parses any supported project dependency file 100% locally in memory.
 */
export function parseProjectManifest(
  rawText: string,
  fileName?: string,
  options?: ParseManifestOptions
): { graph: ParsedProjectGraph | null; error: string | null } {
  const maxPackages =
    typeof options?.maxPackages === 'number' && options.maxPackages > 0
      ? options.maxPackages
      : MAX_GRAPH_PACKAGES;

  if (rawText.length > MAX_MANIFEST_CHARS) {
    return {
      graph: null,
      error:
        'This file is larger than 15 MB. Please upload a smaller lockfile or trim generated build artifacts before scanning.',
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      graph: null,
      error: 'The file or text appears to be empty. Choose a project file or type a few libraries to inspect.',
    };
  }

  const lowerName = (fileName ?? '').toLowerCase();

  // Try JSON formats first (package-lock.json or package.json)
  if (trimmed.startsWith('{') || lowerName.endsWith('.json')) {
    try {
      const parsed = safeParseJsonObject(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.packages || parsed.lockfileVersion) {
          const graph = parsePackageLockJson(parsed, fileName, maxPackages);
          if (graph.nodes.length <= 1) {
            return {
              graph: null,
              error: 'No libraries were found inside this lockfile.',
            };
          }
          return { graph, error: null };
        }
        if (parsed.dependencies || parsed.devDependencies || parsed.peerDependencies) {
          const graph = parsePackageJson(parsed, fileName);
          if (graph.nodes.length <= 1) {
            return {
              graph: null,
              error: 'No libraries were listed in this package.json file.',
            };
          }
          return { graph, error: null };
        }
        return {
          graph: null,
          error:
            'This JSON file does not look like a package-lock.json or package.json project file.',
        };
      }
    } catch {
      return {
        graph: null,
        error:
          'Could not read this JSON file. Please make sure the entire file contents were copied cleanly.',
      };
    }
  }

  // pnpm-lock.yaml
  if (lowerName.includes('pnpm-lock') || /^lockfileVersion:/m.test(trimmed)) {
    const graph = parsePnpmLock(trimmed, fileName, maxPackages);
    if (graph.nodes.length <= 1) {
      return { graph: null, error: 'No packages were found in this pnpm-lock.yaml file.' };
    }
    return { graph, error: null };
  }

  // yarn.lock
  if (
    lowerName.endsWith('yarn.lock') ||
    trimmed.includes('yarn lockfile v1') ||
    trimmed.includes('__metadata:')
  ) {
    const graph = parseYarnLock(trimmed, fileName, maxPackages);
    if (graph.nodes.length <= 1) {
      return { graph: null, error: 'No packages were found in this yarn.lock file.' };
    }
    return { graph, error: null };
  }

  // Rust Cargo.lock
  if (lowerName.endsWith('cargo.lock') || trimmed.includes('[[package]]')) {
    const graph = parseCargoLock(trimmed, fileName, maxPackages);
    if (graph.nodes.length === 0) {
      return { graph: null, error: 'No packages were found in this Cargo.lock file.' };
    }
    return { graph, error: null };
  }

  // Python requirements.txt
  if (
    lowerName.includes('requirements') ||
    (/^[A-Za-z0-9._-]+\s*(==|>=|<=|~=|!=)\s*[0-9]/m.test(trimmed) && !/->|→/.test(trimmed))
  ) {
    const graph = parseRequirementsTxt(trimmed, fileName);
    if (graph.nodes.length <= 1) {
      return { graph: null, error: 'No libraries were found in this requirements file.' };
    }
    return { graph, error: null };
  }

  // Plain text library chains or lines
  const graph = parsePlainList(trimmed, fileName);
  if (graph.nodes.length === 0) {
    return {
      graph: null,
      error: 'Could not recognize any libraries in the text provided.',
    };
  }
  return { graph, error: null };
}

/**
 * Generates an atomic Cypher script to load a ParsedProjectGraph directly into Relate WASM.
 */
export function buildRelateImportScript(parsed: ParsedProjectGraph): string {
  const lines: string[] = [];
  const varMap = new Map<string, string>();

  parsed.nodes.forEach((node, idx) => {
    const v = `n${idx}`;
    varMap.set(node.id, v);
    const primaryLabel = getRiskLabel(node.licenseRisk, node.isRoot);
    const secondaryLabel = node.isRoot ? 'ProjectRoot' : 'Library';
    const props: Record<string, string | number | boolean> = {
      id: node.id,
      name: node.displayName,
      baseName: node.baseName,
      version: node.version,
      license: node.license,
      licenseRisk: node.licenseRisk,
      licenseExplanation: node.licenseExplanation,
      isRoot: node.isRoot,
      isDirect: node.isDirect,
      depth: node.depth,
      devOnly: node.devOnly,
      advisoryId: node.advisoryId ?? '',
      advisoryCve: node.advisoryCve ?? '',
      advisorySeverity: node.advisorySeverity ?? '',
      advisoryFixed: node.advisoryFixed ?? '',
      advisorySummary: node.advisorySummary ?? '',
    };
    const propStr = Object.entries(props)
      .map(([k, val]) => `${k}: ${JSON.stringify(val)}`)
      .join(', ');
    lines.push(`CREATE (${v}:${primaryLabel}:${secondaryLabel} {${propStr}})`);
  });

  parsed.edges.forEach((edge) => {
    const src = varMap.get(edge.fromId);
    const dst = varMap.get(edge.toId);
    if (!src || !dst) return;
    lines.push(`CREATE (${src})-[:${edge.relation}]->(${dst})`);
  });

  lines.push(';');
  return lines.join('\n');
}
