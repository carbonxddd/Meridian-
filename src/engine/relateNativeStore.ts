import fs from 'node:fs';
import path from 'node:path';
import {
  Database,
  type Connection,
  type ParamValue,
  type PlanNode,
} from '@relate/relate';
import type { TransactionalAuditExecutor } from './agentGate';
import type { ComplianceAuditReceipt } from './auditReceipt';
import {
  getRiskLabel,
  parseProjectManifest,
  type ParsedProjectGraph,
} from './dependencyParser';
import { extractMatchedEntitiesFromRows } from './graphModel';
import type { ProjectRiskReport } from './riskAudit';
import { encodeCapabilityVector, SAFE_ALTERNATIVE_CATALOG } from './swapProver';
import type { GraphNode, JsonValue, RelateQueryResult } from './types';

function sanitizeParams(
  params?: Record<string, unknown> | null
): Record<string, ParamValue> | undefined {
  if (!params) return undefined;
  const clean: Record<string, ParamValue> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) {
      clean[k] = null;
    } else if (Array.isArray(v)) {
      clean[k] = v.map((item) => (item === undefined ? null : (item as ParamValue)));
    } else {
      clean[k] = v as ParamValue;
    }
  }
  return clean;
}

export function flattenPlanOperators(node?: PlanNode | null): string[] {
  if (!node) return [];
  const ops: string[] = [node.operator];
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      ops.push(...flattenPlanOperators(child));
    }
  }
  return ops;
}

export interface NativeRelateExecutor extends TransactionalAuditExecutor {
  commit(): void;
  classify(
    query: string,
    params?: Record<string, unknown> | null
  ): {
    queryType: string;
    operators: string[];
    rootOperator: string | null;
    notifications: Array<{ code: string; title: string; severity: string; description: string }>;
  };
}

/**
 * Wraps a live native `@relate/relate` C-ABI connection into the shared
 * `TransactionalAuditExecutor` interface used by all Meridian audit, gate,
 * swap-prover, and release-diff engines.
 */
export function createNativeTransactionalExecutor(conn: Connection): NativeRelateExecutor {
  let txActive = false;

  return {
    begin() {
      conn.begin();
      txActive = true;
    },
    commit() {
      if (!txActive) return;
      conn.commit();
      txActive = false;
    },
    rollback() {
      if (!txActive) return;
      conn.rollback();
      txActive = false;
    },
    isInTransaction() {
      return txActive;
    },
    classify(query, params) {
      const res = conn.classify(query, sanitizeParams(params));
      const root = res.plan?.root ?? null;
      return {
        queryType: res.queryType,
        operators: flattenPlanOperators(root),
        rootOperator: root?.operator ?? null,
        notifications: (res.notifications ?? []).map((n) => ({
          code: n.code,
          title: n.title,
          severity: n.severity,
          description: n.description,
        })),
      };
    },
    execute(query, params, _options): RelateQueryResult {
      const t0 = performance.now();
      try {
        const res = conn.query(query, sanitizeParams(params));
        const rows = (Array.isArray(res.rows) ? res.rows : []) as Array<Record<string, JsonValue>>;
        const matched = extractMatchedEntitiesFromRows(rows);
        const summary = res.consume();
        return {
          query,
          columns: res.columns,
          columnTypes: [],
          rows,
          stats: {
            nodes_created: res.stats.nodes_created,
            nodes_deleted: res.stats.nodes_deleted,
            relationships_created: res.stats.relationships_created,
            relationships_deleted: res.stats.relationships_deleted,
            properties_set: res.stats.properties_set,
          },
          elapsedMs: Number((summary.elapsedMs || performance.now() - t0).toFixed(2)),
          parseMs: Number((summary.parseMs || 0).toFixed(2)),
          planMs: Number((summary.planMs || 0).toFixed(2)),
          executeMs: Number((summary.executeMs || 0).toFixed(2)),
          planCache: 'hit',
          error: null,
          matchedNodeIds: matched.nodeIds,
          matchedEdgeIds: matched.edgeIds,
          hopOrder: matched.hopOrder,
        };
      } catch (err: unknown) {
        return {
          query,
          columns: [],
          columnTypes: [],
          rows: [],
          stats: {},
          elapsedMs: Number((performance.now() - t0).toFixed(2)),
          parseMs: 0,
          planMs: 0,
          executeMs: 0,
          planCache: 'miss',
          error: err instanceof Error ? err.message : String(err),
          matchedNodeIds: [],
          matchedEdgeIds: [],
          hopOrder: [],
        };
      }
    },
  };
}

export interface NativeRelateSession {
  db: Database;
  conn: Connection;
  executor: NativeRelateExecutor;
  dbPath: string;
  checkpoint(): void;
  close(): void;
}

/**
 * Opens a native `@relate/relate` database (`:memory:` or single-file `.rl` path)
 * using the safe `Database.open()` factory (never invoking the private constructor).
 */
export function openNativeRelateStore(
  dbPath: string,
  options?: { readOnly?: boolean }
): NativeRelateSession {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = Database.open(dbPath, options);
  const conn = db.connect();
  const executor = createNativeTransactionalExecutor(conn);
  let closed = false;

  return {
    db,
    conn,
    executor,
    dbPath,
    checkpoint() {
      if (!closed && dbPath !== ':memory:') {
        db.checkpoint();
      }
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        if (executor.isInTransaction()) {
          executor.rollback();
        }
      } catch {
        // Ignore rollback error during teardown
      }
      conn.close();
      db.close();
    },
  };
}

/**
 * Ensures native Relate property indexes exist on `:Library` and `:YourApp`
 * so `UNWIND` edge binding and multi-hop risk lookups use `NodeIndexSeek` instead of full scans.
 */
export function ensureDependencyIndexesNative(conn: Connection): void {
  conn.query('CREATE INDEX IF NOT EXISTS FOR (l:Library) ON (l.id)');
  conn.query('CREATE INDEX IF NOT EXISTS FOR (l:Library) ON (l.licenseRisk)');
  conn.query('CREATE INDEX IF NOT EXISTS FOR (l:Library) ON (l.baseName)');
  conn.query('CREATE INDEX IF NOT EXISTS FOR (l:Library) ON (l.advisoryId)');
  conn.query('CREATE INDEX IF NOT EXISTS FOR (a:YourApp) ON (a.id)');
}

/**
 * Batch-ingests a parsed dependency graph into native `@relate/relate` using
 * parameterized `UNWIND $rows` statements + native property indexes.
 */
export function ingestGraphBatchNative(
  conn: Connection,
  parsed: ParsedProjectGraph,
  batchSize = 2000
): { nodesCreated: number; edgesCreated: number; elapsedMs: number } {
  const t0 = performance.now();
  ensureDependencyIndexesNative(conn);

  // Group nodes by (primaryLabel, secondaryLabel) so each batch is 1 single UNWIND statement
  const buckets = new Map<string, Array<Record<string, unknown>>>();
  for (const node of parsed.nodes) {
    const primaryLabel = getRiskLabel(node.licenseRisk, node.isRoot);
    const secondaryLabel = node.isRoot ? 'ProjectRoot' : 'Library';
    const key = `${primaryLabel}:${secondaryLabel}`;
    const list = buckets.get(key) ?? [];
    list.push({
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
    });
    buckets.set(key, list);
  }

  let nodesCreated = 0;
  let edgesCreated = 0;

  conn.begin();
  try {
    for (const [labelPair, rows] of buckets.entries()) {
      for (let i = 0; i < rows.length; i += batchSize) {
        const slice = rows.slice(i, i + batchSize);
        const res = conn.query(
          `UNWIND $rows AS r
           CREATE (:${labelPair} {
             id: r.id,
             name: r.name,
             baseName: r.baseName,
             version: r.version,
             license: r.license,
             licenseRisk: r.licenseRisk,
             licenseExplanation: r.licenseExplanation,
             isRoot: r.isRoot,
             isDirect: r.isDirect,
             depth: r.depth,
             devOnly: r.devOnly,
             advisoryId: r.advisoryId,
             advisoryCve: r.advisoryCve,
             advisorySeverity: r.advisorySeverity,
             advisoryFixed: r.advisoryFixed,
             advisorySummary: r.advisorySummary
           })`,
          { rows: slice as unknown as ParamValue }
        );
        nodesCreated += res.stats.nodes_created;
      }
    }

    // Separate root->library edges from library->library edges so both endpoints hit NodeIndexSeek!
    const rootIdSet = new Set(parsed.nodes.filter((n) => n.isRoot).map((n) => n.id));
    const rootEdges: Array<{ fromId: string; toId: string }> = [];
    const libEdges: Array<{ fromId: string; toId: string }> = [];

    for (const e of parsed.edges) {
      if (rootIdSet.has(e.fromId)) {
        rootEdges.push({ fromId: e.fromId, toId: e.toId });
      } else {
        libEdges.push({ fromId: e.fromId, toId: e.toId });
      }
    }

    for (let i = 0; i < rootEdges.length; i += batchSize) {
      const slice = rootEdges.slice(i, i + batchSize);
      const res = conn.query(
        `UNWIND $edges AS e
         MATCH (a:YourApp {id: e.fromId})
         MATCH (b:Library {id: e.toId})
         CREATE (a)-[:DEPENDS_ON]->(b)`,
        { edges: slice }
      );
      edgesCreated += res.stats.relationships_created;
    }

    for (let i = 0; i < libEdges.length; i += batchSize) {
      const slice = libEdges.slice(i, i + batchSize);
      const res = conn.query(
        `UNWIND $edges AS e
         MATCH (a:Library {id: e.fromId})
         MATCH (b:Library {id: e.toId})
         CREATE (a)-[:DEPENDS_ON]->(b)`,
        { edges: slice }
      );
      edgesCreated += res.stats.relationships_created;
    }

    conn.commit();
  } catch (err) {
    conn.rollback();
    throw err;
  }

  return {
    nodesCreated,
    edgesCreated,
    elapsedMs: Number((performance.now() - t0).toFixed(2)),
  };
}

/**
 * Seeds `:SafeAlternative` vector nodes and creates a native Relate `VECTOR INDEX`
 * inside a persistent `.rl` store so cosine swap queries work out of the box.
 */
export function seedSafeAlternativesNative(conn: Connection): {
  vectorIndexCreated: boolean;
  seededCount: number;
} {
  let vectorIndexCreated = true;
  try {
    conn.query(
      'CREATE VECTOR INDEX safe_alt_vec IF NOT EXISTS FOR (a:SafeAlternative) ON (a.vec) OPTIONS {indexConfig: {`vector.dimensions`: 16, `vector.similarity_function`: "cosine"}}'
    );
  } catch {
    try {
      conn.query('CREATE VECTOR INDEX safe_alt_vec IF NOT EXISTS FOR (a:SafeAlternative) ON (a.vec)');
    } catch {
      vectorIndexCreated = false;
    }
  }

  const rows = SAFE_ALTERNATIVE_CATALOG.map((alt) => ({
    name: alt.name,
    version: alt.version,
    license: alt.license,
    ecosystem: alt.ecosystem,
    summary: alt.summary,
    vec: encodeCapabilityVector(alt.name, alt.keywords),
  }));

  conn.begin();
  try {
    conn.query('MATCH (a:SafeAlternative) DETACH DELETE a');
    const res = conn.query(
      `UNWIND $rows AS r
       CREATE (:SafeAlternative {
         name: r.name,
         version: r.version,
         license: r.license,
         ecosystem: r.ecosystem,
         summary: r.summary,
         vec: r.vec
       })`,
      { rows }
    );
    conn.commit();
    return {
      vectorIndexCreated,
      seededCount: res.stats.nodes_created,
    };
  } catch (err) {
    conn.rollback();
    throw err;
  }
}

/**
 * Persists a tamper-evident `:AuditSnapshot` and its `:RiskFinding` nodes inside
 * a single-file `.rl` Relate database using an ACID transaction + `db.checkpoint()`.
 */
export function appendAuditSnapshotToRl(
  dbPath: string,
  payload: {
    receipt: ComplianceAuditReceipt;
    report: ProjectRiskReport;
    projectName: string;
    formatLabel: string;
  }
): { snapshotId: string; findingsRecorded: number; dbPath: string } {
  const session = openNativeRelateStore(dbPath);
  try {
    session.conn.query(
      'CREATE INDEX IF NOT EXISTS FOR (s:AuditSnapshot) ON (s.receiptId)'
    );
    session.conn.begin();
    try {
      session.conn.query(
        `CREATE (s:AuditSnapshot {
           receiptId: $receiptId,
           issuedAtIso: $issuedAtIso,
           projectName: $projectName,
           formatLabel: $formatLabel,
           manifestSha256: $manifestSha256,
           verdictSha256: $verdictSha256,
           totalLibraries: $totalLibraries,
           strictLicenseCount: $strictLicenseCount,
           reviewLicenseCount: $reviewLicenseCount,
           duplicateGroupCount: $duplicateGroupCount,
           circularLoopCount: $circularLoopCount,
           headline: $headline
         })`,
        {
          receiptId: payload.receipt.receiptId,
          issuedAtIso: payload.receipt.issuedAtIso,
          projectName: payload.projectName,
          formatLabel: payload.formatLabel,
          manifestSha256: payload.receipt.manifestSha256,
          verdictSha256: payload.receipt.verdictSha256,
          totalLibraries: payload.report.totalLibraries,
          strictLicenseCount: payload.report.strictLicenseCount,
          reviewLicenseCount: payload.report.reviewLicenseCount,
          duplicateGroupCount: payload.report.duplicateGroupCount,
          circularLoopCount: payload.report.circularLoopCount,
          headline: payload.report.plainEnglishHeadline,
        }
      );

      const findingRows = payload.report.findings.map((f) => ({
        findingId: f.id,
        category: f.category,
        severity: f.severity,
        title: f.title,
        targetName: f.targetName,
        pathSummary: f.pathNames.join(' -> '),
        cutPoint: f.recommendedCutPoint?.name ?? '',
      }));

      if (findingRows.length > 0) {
        session.conn.query(
          `MATCH (s:AuditSnapshot {receiptId: $receiptId})
           WITH s
           UNWIND $findings AS f
           CREATE (rf:RiskFinding {
             findingId: f.findingId,
             category: f.category,
             severity: f.severity,
             title: f.title,
             targetName: f.targetName,
             pathSummary: f.pathSummary,
             cutPoint: f.cutPoint
           })
           CREATE (s)-[:RECORDED_FINDING]->(rf)`,
          { receiptId: payload.receipt.receiptId, findings: findingRows }
        );
      }

      session.conn.commit();
      session.checkpoint();
      return {
        snapshotId: payload.receipt.receiptId,
        findingsRecorded: findingRows.length,
        dbPath: path.resolve(dbPath),
      };
    } catch (err) {
      session.conn.rollback();
      throw err;
    }
  } finally {
    session.close();
  }
}

export interface LoadedNativeRelateContext {
  session: NativeRelateSession;
  executor: NativeRelateExecutor;
  parsed: ParsedProjectGraph;
  rawText: string;
  fileName: string;
  nodes: GraphNode[];
  ingestMs: number;
  close(): void;
}

/**
 * Parses a manifest (untrimmed by default in native Node mode) and batch-loads it
 * into `@relate/relate` (either `:memory:` or a single-file `.rl` store).
 */
export function loadManifestIntoNativeRelate(
  rawText: string,
  fileName: string,
  options?: { dbPath?: string; maxPackages?: number; seedVectors?: boolean; overwrite?: boolean }
): LoadedNativeRelateContext {
  const { graph, error } = parseProjectManifest(rawText, fileName, {
    maxPackages: options?.maxPackages ?? 50000,
  });
  if (error || !graph) {
    throw new Error(error || 'Unable to parse the supplied project manifest.');
  }

  const dbPath = options?.dbPath ?? ':memory:';
  if (dbPath !== ':memory:' && options?.overwrite && fs.existsSync(dbPath)) {
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(`${dbPath}.wal`, { force: true });
    fs.rmSync(`${dbPath}.lock`, { force: true });
  }

  const session = openNativeRelateStore(dbPath);
  const { elapsedMs: ingestMs } = ingestGraphBatchNative(session.conn, graph);

  if (options?.seedVectors) {
    seedSafeAlternativesNative(session.conn);
  }
  if (dbPath !== ':memory:') {
    session.checkpoint();
  }

  const nodesRes = session.executor.execute(
    'MATCH (n) WHERE n:YourApp OR n:Library RETURN id(n) AS nid, labels(n) AS labels, properties(n) AS props',
    null,
    { readOnly: true }
  );
  const nodes: GraphNode[] = nodesRes.rows.map((r) => {
    const props = (r.props && typeof r.props === 'object' ? r.props : {}) as Record<
      string,
      JsonValue
    >;
    const labels = Array.isArray(r.labels) ? r.labels.map(String) : ['Library'];
    return {
      internalId: Number(r.nid),
      uid: String(props.id ?? r.nid),
      name: String(props.name ?? 'Library'),
      labels,
      primaryLabel: labels[0] ?? 'Library',
      properties: props,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    };
  });

  return {
    session,
    executor: session.executor,
    parsed: graph,
    rawText,
    fileName,
    nodes,
    ingestMs,
    close: () => session.close(),
  };
}

/**
 * Executes a Cypher 25 query directly against any committed or persisted `.rl` file.
 */
export function queryRlDatabase(
  dbPath: string,
  cypher: string,
  params?: Record<string, unknown> | null,
  readOnly = true
): {
  dbPath: string;
  readOnly: boolean;
  columns: string[];
  rows: Array<Record<string, JsonValue>>;
  elapsedMs: number;
  planOperators: string[];
  error: string | null;
} {
  const resolved = path.resolve(dbPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Relate database file not found: ${resolved}`);
  }
  const session = openNativeRelateStore(resolved, { readOnly });
  try {
    let planOperators: string[] = [];
    try {
      const classified = session.executor.classify(cypher, params);
      planOperators = classified.operators;
    } catch {
      planOperators = [];
    }
    const res = session.executor.execute(cypher, params, { readOnly });
    return {
      dbPath: resolved,
      readOnly,
      columns: res.columns,
      rows: res.rows,
      elapsedMs: res.elapsedMs,
      planOperators,
      error: res.error,
    };
  } finally {
    session.close();
  }
}
