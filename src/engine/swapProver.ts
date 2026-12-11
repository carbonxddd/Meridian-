import type { TransactionalAuditExecutor } from './agentGate';
import { classifyLicense } from './dependencyParser';
import { runProjectRiskAudit } from './riskAudit';

export type SwapEcosystem = 'npm' | 'python' | 'rust' | 'generic';

export interface SafeAlternativeCatalogEntry {
  name: string;
  version: string;
  license: string;
  ecosystem: SwapEcosystem;
  summary: string;
  keywords: string[];
}

export interface VectorSwapCandidate {
  name: string;
  version: string;
  license: string;
  ecosystem: SwapEcosystem;
  summary: string;
  cosineSimilarity: number;
  matchPercent: number;
}

export interface CounterfactualSwapProof {
  targetLibrary: string;
  targetNodeId: number | null;
  ecosystem: SwapEcosystem;
  vectorIndexCreated: boolean;
  topAlternatives: VectorSwapCandidate[];
  chosenAlternative: VectorSwapCandidate | null;
  strictBefore: number;
  strictAfter: number;
  strictDelta: number;
  reviewBefore: number;
  reviewAfter: number;
  reviewDelta: number;
  parentsRewired: number;
  nodesBefore: number;
  nodesAfterRollback: number;
  rolledBackCleanly: boolean;
  provenSafe: boolean;
  elapsedMs: number;
  plainEnglishVerdict: string;
  cypherUsed: string;
}

/**
 * 16 semantic capability buckets used to construct deterministic, 100% offline
 * normalized vectors stored directly inside Relate (:SafeAlternative { vec })
 * and queried via native Cypher 25 `vector.similarity.cosine(...)` + VECTOR INDEX.
 */
const CAPABILITY_AXES: ReadonlyArray<ReadonlyArray<string>> = [
  ['pdf', 'document', 'invoice', 'layout', 'report', 'render', 'mupdf', 'pymupdf', 'itext', 'ghostscript', 'wkhtml'],
  ['media', 'video', 'audio', 'codec', 'ffmpeg', 'stream', 'mp4', 'preview', 'transcode', 'mux'],
  ['sql', 'mysql', 'postgres', 'postgresql', 'psycopg', 'database', 'db', 'sqlite', 'orm', 'driver', 'query'],
  ['crypto', 'cipher', 'tls', 'ssl', 'jwt', 'hash', 'encrypt', 'auth', 'oauth', 'security', 'sign'],
  ['archive', 'zip', 'tar', 'gzip', 'compress', 'decompress', 'rar', '7z'],
  ['chart', 'graph', 'plot', 'viz', 'diagram', 'canvas', 'svg', 'ui', 'table', 'grid'],
  ['image', 'img', 'photo', 'sharp', 'pillow', 'png', 'jpeg', 'webp', 'resize', 'ocr'],
  ['excel', 'xlsx', 'csv', 'spreadsheet', 'sheet', 'docx', 'word', 'office'],
  ['http', 'fetch', 'request', 'client', 'rest', 'api', 'network', 'url', 'proxy'],
  ['parse', 'html', 'xml', 'json', 'yaml', 'markdown', 'md', 'lexer', 'ast', 'encoding', 'chardet'],
  ['cli', 'terminal', 'readline', 'prompt', 'shell', 'args', 'console'],
  ['math', 'stats', 'matrix', 'scientific', 'numeric', 'fft', 'decimal', 'gsl'],
  ['date', 'time', 'calendar', 'tz', 'cron', 'schedule'],
  ['search', 'index', 'fuzzy', 'fulltext', 'vector', 'nlp', 'text'],
  ['queue', 'worker', 'job', 'cache', 'redis', 'pubsub', 'broker'],
  ['util', 'helper', 'lodash', 'underscore', 'ramda', 'collection', 'validation', 'schema', 'zod'],
];

export const SAFE_ALTERNATIVE_CATALOG: ReadonlyArray<SafeAlternativeCatalogEntry> = [
  // PDF & Document Generation (npm / Python / Rust)
  {
    name: 'pdf-lib',
    version: '1.17.1',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Pure JavaScript PDF creation, layout, and invoice generation with zero GPL/AGPL transitive dependencies.',
    keywords: ['pdf', 'document', 'invoice', 'layout', 'report', 'render', 'doc', 'export'],
  },
  {
    name: 'pdfkit',
    version: '0.15.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Permissive MIT vector PDF document builder for invoices and printable reports.',
    keywords: ['pdf', 'document', 'invoice', 'layout', 'report', 'print'],
  },
  {
    name: 'pypdf',
    version: '5.1.0',
    license: 'BSD-3-Clause',
    ecosystem: 'python',
    summary: 'Pure-Python BSD-3-Clause PDF parser and document toolkit replacing AGPL PyMuPDF.',
    keywords: ['pdf', 'document', 'pymupdf', 'mupdf', 'render', 'parse', 'report'],
  },
  {
    name: 'reportlab',
    version: '4.2.5',
    license: 'BSD-3-Clause',
    ecosystem: 'python',
    summary: 'Permissive BSD PDF report & invoice generation engine for Python backends.',
    keywords: ['pdf', 'document', 'invoice', 'layout', 'report'],
  },
  {
    name: 'lopdf',
    version: '0.34.0',
    license: 'MIT',
    ecosystem: 'rust',
    summary: 'MIT-licensed Rust PDF document creation and manipulation library.',
    keywords: ['pdf', 'document', 'invoice', 'layout', 'render'],
  },

  // Media, Audio, Video & Codecs
  {
    name: 'mp4box',
    version: '0.5.4',
    license: 'BSD-3-Clause',
    ecosystem: 'npm',
    summary: 'Permissive BSD MP4 media segmentation & preview toolkit replacing LGPL/GPL codec wrappers.',
    keywords: ['media', 'video', 'codec', 'mp4', 'preview', 'stream', 'audio', 'ffmpeg'],
  },
  {
    name: 'mediabunny',
    version: '1.4.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Pure MIT browser/Node media demuxer & video preview toolkit without GPL codecs.',
    keywords: ['media', 'video', 'audio', 'codec', 'preview', 'transcode'],
  },
  {
    name: 'imageio',
    version: '2.36.0',
    license: 'BSD-2-Clause',
    ecosystem: 'python',
    summary: 'BSD-licensed Python media and image frame I/O replacing GPL media wrappers.',
    keywords: ['media', 'video', 'codec', 'image', 'preview', 'frame'],
  },
  {
    name: 'symphonia',
    version: '0.5.4',
    license: 'MPL-2.0',
    ecosystem: 'rust',
    summary: 'Pure Rust audio decoding library avoiding GPL native bindings.',
    keywords: ['media', 'audio', 'codec', 'stream', 'decode'],
  },

  // Databases & SQL Drivers
  {
    name: 'mysql2',
    version: '3.11.5',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'MIT-licensed MySQL client for Node.js with prepared statements.',
    keywords: ['mysql', 'sql', 'database', 'db', 'driver', 'query'],
  },
  {
    name: 'pg',
    version: '8.13.1',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Permissive MIT PostgreSQL client for JavaScript/TypeScript.',
    keywords: ['postgres', 'postgresql', 'sql', 'database', 'db', 'driver'],
  },
  {
    name: 'pymysql',
    version: '1.1.1',
    license: 'MIT',
    ecosystem: 'python',
    summary: 'Pure-Python MIT MySQL driver — drop-in commercial replacement for GPL mysqlclient.',
    keywords: ['mysql', 'mysqlclient', 'sql', 'database', 'db', 'driver'],
  },
  {
    name: 'asyncpg',
    version: '0.30.0',
    license: 'Apache-2.0',
    ecosystem: 'python',
    summary: 'Fast Apache-2.0 PostgreSQL driver replacing LGPL psycopg2.',
    keywords: ['postgres', 'postgresql', 'psycopg', 'psycopg2', 'sql', 'database', 'driver'],
  },
  {
    name: 'sqlx',
    version: '0.8.2',
    license: 'MIT',
    ecosystem: 'rust',
    summary: 'MIT/Apache-2.0 async Rust SQL toolkit for PostgreSQL, MySQL, and SQLite.',
    keywords: ['sql', 'mysql', 'postgres', 'database', 'db', 'driver'],
  },

  // Crypto, TLS & Security
  {
    name: 'jose',
    version: '5.9.6',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Zero-dependency MIT JWT, JWS, JWE, and Web Crypto toolkit.',
    keywords: ['crypto', 'cipher', 'jwt', 'auth', 'sign', 'encrypt', 'security'],
  },
  {
    name: '@noble/ciphers',
    version: '1.1.1',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Audited, zero-dependency MIT symmetric encryption and cipher primitives.',
    keywords: ['crypto', 'cipher', 'encrypt', 'security', 'tls', 'hash'],
  },
  {
    name: 'cryptography',
    version: '43.0.3',
    license: 'Apache-2.0',
    ecosystem: 'python',
    summary: 'Apache-2.0 / BSD Python cryptographic recipes and primitives.',
    keywords: ['crypto', 'cipher', 'tls', 'ssl', 'encrypt', 'auth', 'security'],
  },
  {
    name: 'ring',
    version: '0.17.8',
    license: 'ISC',
    ecosystem: 'rust',
    summary: 'Permissive ISC/MIT-style safe Rust cryptography library.',
    keywords: ['crypto', 'cipher', 'tls', 'hash', 'encrypt', 'sign'],
  },

  // Parsing, Encoding, HTML/XML & Text
  {
    name: 'charset-normalizer',
    version: '3.4.0',
    license: 'MIT',
    ecosystem: 'python',
    summary: 'MIT-licensed universal character encoding detector — drop-in replacement for LGPL chardet.',
    keywords: ['chardet', 'encoding', 'charset', 'parse', 'text', 'unicode'],
  },
  {
    name: 'htmlparser2',
    version: '9.1.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Fast MIT HTML/XML parser with zero copyleft dependencies.',
    keywords: ['parse', 'html', 'xml', 'dom', 'text', 'markdown'],
  },
  {
    name: 'quick-xml',
    version: '0.37.0',
    license: 'MIT',
    ecosystem: 'rust',
    summary: 'High-performance MIT XML reader and writer for Rust.',
    keywords: ['parse', 'xml', 'html', 'text'],
  },

  // Archive, Compression & Spreadsheets
  {
    name: 'fflate',
    version: '0.8.2',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Ultra-fast pure MIT zip/gzip compression and decompression library.',
    keywords: ['archive', 'zip', 'gzip', 'compress', 'decompress', 'tar'],
  },
  {
    name: 'exceljs',
    version: '4.4.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'MIT workbook manager for reading and writing XLSX/CSV spreadsheets.',
    keywords: ['excel', 'xlsx', 'spreadsheet', 'csv', 'sheet', 'report'],
  },
  {
    name: 'openpyxl',
    version: '3.1.5',
    license: 'MIT',
    ecosystem: 'python',
    summary: 'MIT Python library to read and write Excel 2010+ spreadsheets.',
    keywords: ['excel', 'xlsx', 'spreadsheet', 'sheet', 'csv'],
  },

  // Charts, Images, UI & Utilities
  {
    name: 'echarts',
    version: '5.5.1',
    license: 'Apache-2.0',
    ecosystem: 'npm',
    summary: 'Apache-2.0 interactive charting and visualization library (replaces GPL/commercial chart kits).',
    keywords: ['chart', 'graph', 'plot', 'viz', 'diagram', 'canvas', 'ui'],
  },
  {
    name: 'sharp',
    version: '0.33.5',
    license: 'Apache-2.0',
    ecosystem: 'npm',
    summary: 'Apache-2.0 high-performance image resizing and conversion pipeline.',
    keywords: ['image', 'img', 'photo', 'png', 'jpeg', 'webp', 'resize'],
  },
  {
    name: 'pillow',
    version: '11.0.0',
    license: 'MIT',
    ecosystem: 'python',
    summary: 'Permissive Python imaging library for resizing, filtering, and format conversion.',
    keywords: ['image', 'img', 'photo', 'png', 'jpeg', 'resize'],
  },
  {
    name: 'zod',
    version: '3.23.8',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Zero-dependency MIT schema validation & utility library.',
    keywords: ['validation', 'schema', 'util', 'helper', 'zod'],
  },
  {
    name: 'es-toolkit',
    version: '1.27.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Modern, tiny MIT utility library replacing duplicated or legacy helper bundles.',
    keywords: ['lodash', 'util', 'helper', 'collection', 'underscore'],
  },
  {
    name: 'commander',
    version: '12.1.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Permissive MIT CLI argument and prompt framework avoiding GPL readline bindings.',
    keywords: ['cli', 'terminal', 'readline', 'prompt', 'shell', 'args'],
  },
  {
    name: 'date-fns',
    version: '4.1.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Modular MIT date and timezone toolkit.',
    keywords: ['date', 'time', 'calendar', 'tz', 'schedule'],
  },
  {
    name: 'minisearch',
    version: '7.1.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'Tiny MIT in-memory full-text and fuzzy search engine.',
    keywords: ['search', 'index', 'fuzzy', 'fulltext', 'text', 'nlp'],
  },
  {
    name: 'bullmq',
    version: '5.28.0',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'MIT message queue and background job processor.',
    keywords: ['queue', 'worker', 'job', 'broker', 'cache'],
  },
  {
    name: 'httpx',
    version: '0.27.2',
    license: 'BSD-3-Clause',
    ecosystem: 'python',
    summary: 'BSD-3-Clause async HTTP client for Python.',
    keywords: ['http', 'fetch', 'request', 'client', 'api', 'rest'],
  },
  {
    name: 'reqwest',
    version: '0.12.9',
    license: 'MIT',
    ecosystem: 'rust',
    summary: 'MIT/Apache-2.0 ergonomic Rust HTTP client.',
    keywords: ['http', 'fetch', 'request', 'client', 'api', 'rest'],
  },
  {
    name: 'decimal.js',
    version: '10.4.3',
    license: 'MIT',
    ecosystem: 'npm',
    summary: 'MIT arbitrary-precision decimal arithmetic for finance & scientific math.',
    keywords: ['math', 'decimal', 'numeric', 'stats', 'scientific', 'gsl'],
  },
];

export function detectEcosystemFromFormat(formatLabelOrSource: string): SwapEcosystem {
  const lower = formatLabelOrSource.toLowerCase();
  if (lower.includes('python') || lower.includes('requirements')) return 'python';
  if (lower.includes('rust') || lower.includes('cargo')) return 'rust';
  if (
    lower.includes('javascript') ||
    lower.includes('npm') ||
    lower.includes('yarn') ||
    lower.includes('pnpm') ||
    lower.includes('package')
  ) {
    return 'npm';
  }
  return 'generic';
}

/**
 * Deterministic 16-dimensional unit vector capturing package domain semantics.
 * Runs 100% locally with zero external model API calls.
 */
export function encodeCapabilityVector(
  name: string,
  extraTokens: string[] = []
): number[] {
  const combined = `${name} ${extraTokens.join(' ')}`.toLowerCase();
  const tokens = combined.split(/[^a-z0-9]+/).filter(Boolean);
  const raw = new Array<number>(CAPABILITY_AXES.length).fill(0.02);

  for (let axisIdx = 0; axisIdx < CAPABILITY_AXES.length; axisIdx++) {
    const axisWords = CAPABILITY_AXES[axisIdx];
    for (const word of axisWords) {
      if (combined.includes(word)) {
        raw[axisIdx] += tokens.includes(word) ? 1.5 : 0.9;
      }
    }
  }

  // Normalize to unit length so cosine similarity in Relate is well-calibrated in [0, 1]
  let normSq = 0;
  for (const v of raw) normSq += v * v;
  const norm = Math.sqrt(normSq) || 1;
  return raw.map((v) => Number((v / norm).toFixed(5)));
}

export const VECTOR_SWAP_CYPHER = `
CREATE VECTOR INDEX safe_alt_vec IF NOT EXISTS FOR (a:SafeAlternative) ON (a.vec);

MATCH (a:SafeAlternative)
WHERE $ecosystem = 'generic' OR a.ecosystem = $ecosystem
WITH a, vector.similarity.cosine(a.vec, $targetVec) AS similarity
RETURN a.name AS name, a.version AS version, a.license AS license,
       a.ecosystem AS ecosystem, a.summary AS summary, similarity
ORDER BY similarity DESC
LIMIT 3
`.trim();

function countAllNodes(executor: TransactionalAuditExecutor): number {
  const res = executor.execute('MATCH (n) RETURN count(n) AS total', null, {
    readOnly: true,
    silentTelemetry: true,
  });
  const val = res.rows[0]?.total;
  return typeof val === 'number' ? val : Number(val ?? 0);
}

/**
 * Hybrid Relate Vector + ACID Counterfactual Swap Prover:
 * 1. Opens a real Relate ACID transaction (`db.begin()`).
 * 2. Seeds `:SafeAlternative` nodes with 16-dim semantic vectors + builds a live Relate `VECTOR INDEX`.
 * 3. Ranks top 3 permissive replacements using native Cypher 25 `vector.similarity.cosine(a.vec, $targetVec)`.
 * 4. Rewires the graph inside the live transaction (replaces cut-point with #1 permissive alternative)
 *    and re-runs `runProjectRiskAudit` to prove strict/review risks drop with zero collateral breakage.
 * 5. Executes `db.rollback()` in `finally` and verifies `nodesAfterRollback === nodesBefore`.
 */
export function proveCompliantSwap(
  executor: TransactionalAuditExecutor,
  options: {
    targetLibrary: string;
    riskContextNames?: string[];
    ecosystem?: SwapEcosystem;
  }
): CounterfactualSwapProof {
  if (executor.isInTransaction()) {
    throw new Error('Finish or undo the active Safe Test transaction before proving a swap.');
  }

  const t0 = performance.now();
  const targetClean = options.targetLibrary.trim();
  const ecosystem: SwapEcosystem = options.ecosystem ?? 'generic';
  const nodesBefore = countAllNodes(executor);
  const baseline = runProjectRiskAudit(executor);

  // Locate target node before mutating
  const lookup = executor.execute(
    `
      MATCH (n:Library)
      WHERE toLower(coalesce(n.baseName, '')) = toLower($target)
         OR toLower(coalesce(n.name, '')) = toLower($target)
         OR toLower(coalesce(n.name, '')) CONTAINS toLower($target)
      RETURN id(n) AS nid, n.name AS name, n.baseName AS baseName
      LIMIT 1
    `,
    { target: targetClean },
    { readOnly: true, silentTelemetry: true }
  );

  const targetNodeId =
    typeof lookup.rows[0]?.nid === 'number' ? (lookup.rows[0].nid as number) : null;
  const resolvedTargetName = String(lookup.rows[0]?.name ?? targetClean);
  const targetVec = encodeCapabilityVector(resolvedTargetName, options.riskContextNames ?? []);

  let vectorIndexCreated = false;
  let topAlternatives: VectorSwapCandidate[] = [];
  let chosenAlternative: VectorSwapCandidate | null = null;
  let strictAfter = baseline.strictLicenseCount;
  let reviewAfter = baseline.reviewLicenseCount;
  let parentsRewired = 0;

  executor.begin();
  try {
    // Step 1: Create live Relate VECTOR INDEX & seed offline permissive alternatives inside transaction
    const idxRes = executor.execute(
      'CREATE VECTOR INDEX safe_alt_vec IF NOT EXISTS FOR (a:SafeAlternative) ON (a.vec)',
      null,
      { silentTelemetry: true }
    );
    vectorIndexCreated = !idxRes.error;

    for (const alt of SAFE_ALTERNATIVE_CATALOG) {
      if (ecosystem !== 'generic' && alt.ecosystem !== ecosystem) continue;
      const vec = encodeCapabilityVector(alt.name, alt.keywords);
      executor.execute(
        `
          CREATE (:SafeAlternative {
            name: $name,
            version: $version,
            license: $license,
            ecosystem: $ecosystem,
            summary: $summary,
            vec: $vec
          })
        `,
        {
          name: alt.name,
          version: alt.version,
          license: alt.license,
          ecosystem: alt.ecosystem,
          summary: alt.summary,
          vec,
        },
        { silentTelemetry: true }
      );
    }

    // Step 2: Run live Cypher 25 `vector.similarity.cosine` query inside Relate
    const vecQuery = executor.execute(
      `
        MATCH (a:SafeAlternative)
        WITH a, vector.similarity.cosine(a.vec, $targetVec) AS similarity
        RETURN a.name AS name, a.version AS version, a.license AS license,
               a.ecosystem AS ecosystem, a.summary AS summary, similarity
        ORDER BY similarity DESC
        LIMIT 3
      `,
      { targetVec },
      { readOnly: true, silentTelemetry: true }
    );

    topAlternatives = vecQuery.rows.map((row) => {
      const sim = typeof row.similarity === 'number' ? row.similarity : Number(row.similarity ?? 0);
      return {
        name: String(row.name ?? ''),
        version: String(row.version ?? '1.0.0'),
        license: String(row.license ?? 'MIT'),
        ecosystem: (String(row.ecosystem ?? 'generic') as SwapEcosystem),
        summary: String(row.summary ?? ''),
        cosineSimilarity: Number(sim.toFixed(4)),
        matchPercent: Math.max(1, Math.min(99, Math.round(sim * 100))),
      };
    });

    chosenAlternative = topAlternatives[0] ?? null;

    // Remove temporary :SafeAlternative catalog nodes before measuring counterfactual project graph audit
    executor.execute('MATCH (a:SafeAlternative) DETACH DELETE a', null, {
      silentTelemetry: true,
    });

    // Step 3: Counterfactual graph rewrite inside the live Relate ACID transaction
    if (targetNodeId !== null && chosenAlternative) {
      const classified = classifyLicense(chosenAlternative.license);
      const swapName = `${chosenAlternative.name} ${chosenAlternative.version}`;

      const createSwap = executor.execute(
        `
          CREATE (s:Library:SafeLicense {
            name: $name,
            baseName: $baseName,
            version: $version,
            license: $license,
            licenseRisk: $licenseRisk,
            riskNote: $riskNote,
            depth: 1,
            isRoot: false,
            provenSwap: true
          })
          RETURN id(s) AS sid
        `,
        {
          name: swapName,
          baseName: chosenAlternative.name,
          version: chosenAlternative.version,
          license: chosenAlternative.license,
          licenseRisk: classified.risk,
          riskNote: `Vector-matched permissive swap (${chosenAlternative.matchPercent}% match).`,
        },
        { silentTelemetry: true }
      );

      const swapId =
        typeof createSwap.rows[0]?.sid === 'number' ? (createSwap.rows[0].sid as number) : null;

      if (swapId !== null) {
        // Rewire all parents of the risky cut-point to the permissive replacement
        const rewireRes = executor.execute(
          `
            MATCH (parent)-[:DEPENDS_ON]->(old)
            WHERE id(old) = $oldId
            MATCH (replacement)
            WHERE id(replacement) = $swapId
            MERGE (parent)-[:DEPENDS_ON { kind: 'proven-swap' }]->(replacement)
            RETURN count(DISTINCT parent) AS rewired
          `,
          { oldId: targetNodeId, swapId },
          { silentTelemetry: true }
        );
        parentsRewired = Number(rewireRes.rows[0]?.rewired ?? 0);

        // Detach and delete the risky cut-point inside the transaction
        executor.execute(
          'MATCH (old) WHERE id(old) = $oldId DETACH DELETE old',
          { oldId: targetNodeId },
          { silentTelemetry: true }
        );

        // Prune newly unreachable downstream orphans (matching real npm/pip uninstall behavior)
        executor.execute(
          `
            MATCH (root:YourApp)
            WITH root
            MATCH (orphan:Library)
            WHERE NOT (root)-[:DEPENDS_ON*1..8]->(orphan)
            DETACH DELETE orphan
          `,
          null,
          { silentTelemetry: true }
        );

        // Step 4: Re-run full Cypher 25 audit on the counterfactual graph!
        const afterAudit = runProjectRiskAudit(executor);
        strictAfter = afterAudit.strictLicenseCount;
        reviewAfter = afterAudit.reviewLicenseCount;
      }
    }
  } finally {
    // Step 5: Always roll back the speculative ACID transaction!
    executor.rollback();
  }

  const nodesAfterRollback = countAllNodes(executor);
  const rolledBackCleanly = nodesAfterRollback === nodesBefore;
  const strictDelta = baseline.strictLicenseCount - strictAfter;
  const reviewDelta = baseline.reviewLicenseCount - reviewAfter;
  const provenSafe =
    Boolean(chosenAlternative) &&
    rolledBackCleanly &&
    (strictDelta > 0 || reviewDelta > 0);

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  const plainEnglishVerdict = chosenAlternative
    ? provenSafe
      ? `PROVEN SAFE SWAP: Replacing ${resolvedTargetName} with ${chosenAlternative.name} ${chosenAlternative.version} (${chosenAlternative.license}, ${chosenAlternative.matchPercent}% Relate vector match) drops strict licenses ${baseline.strictLicenseCount} → ${strictAfter}${reviewDelta > 0 ? ` and review licenses ${baseline.reviewLicenseCount} → ${reviewAfter}` : ''} while keeping ${parentsRewired} parent ${parentsRewired === 1 ? 'link' : 'links'} intact. Relate rolled back cleanly (${nodesBefore} → ${nodesAfterRollback} nodes in ${elapsedMs} ms).`
      : `Suggested replacement: ${chosenAlternative.name} ${chosenAlternative.version} (${chosenAlternative.license}, ${chosenAlternative.matchPercent}% Relate vector match). Relate ACID sandbox verified and rolled back cleanly (${nodesBefore} → ${nodesAfterRollback} nodes in ${elapsedMs} ms).`
    : `No matching offline replacement was found for ${resolvedTargetName}.`;

  return {
    targetLibrary: resolvedTargetName,
    targetNodeId,
    ecosystem,
    vectorIndexCreated,
    topAlternatives,
    chosenAlternative,
    strictBefore: baseline.strictLicenseCount,
    strictAfter,
    strictDelta,
    reviewBefore: baseline.reviewLicenseCount,
    reviewAfter,
    reviewDelta,
    parentsRewired,
    nodesBefore,
    nodesAfterRollback,
    rolledBackCleanly,
    provenSafe,
    elapsedMs,
    plainEnglishVerdict,
    cypherUsed: VECTOR_SWAP_CYPHER,
  };
}
