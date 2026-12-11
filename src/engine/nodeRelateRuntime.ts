import fs from 'node:fs';
import path from 'node:path';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import type { TransactionalAuditExecutor } from './agentGate';
import {
  buildRelateImportScript,
  parseProjectManifest,
  type ParsedProjectGraph,
} from './dependencyParser';
import { extractMatchedEntitiesFromRows } from './graphModel';
import type { GraphNode, JsonValue, RelateQueryResult } from './types';

const MAX_LOCAL_FILE_BYTES = 15 * 1024 * 1024;
let wasmInitialized = false;

export async function ensureNodeRelateWasm(): Promise<void> {
  if (wasmInitialized) return;
  const wasmPath = path.resolve(
    process.cwd(),
    'node_modules/@relate/relate-wasm/relate_bg.wasm'
  );
  const wasmBytes = fs.readFileSync(wasmPath);
  await init({ module_or_path: wasmBytes });
  wasmInitialized = true;
}

export function createNodeTransactionalExecutor(db: RelateDb): TransactionalAuditExecutor {
  let txActive = false;

  return {
    begin() {
      db.begin();
      txActive = true;
    },
    rollback() {
      if (!txActive) return;
      db.rollback();
      txActive = false;
    },
    isInTransaction() {
      return txActive;
    },
    execute(query, params, options): RelateQueryResult {
      const t0 = performance.now();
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
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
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

export function readSafeManifestFile(filePath: string): {
  rawText: string;
  fileName: string;
  resolvedPath: string;
} {
  const resolved = path.resolve(filePath);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${filePath}`);
  }
  if (stat.size > MAX_LOCAL_FILE_BYTES) {
    throw new Error(
      `File exceeds the 15 MB safety limit (${(stat.size / (1024 * 1024)).toFixed(1)} MB).`
    );
  }
  return {
    rawText: fs.readFileSync(resolved, 'utf8'),
    fileName: path.basename(resolved),
    resolvedPath: resolved,
  };
}

export interface LoadedNodeRelateContext {
  db: RelateDb;
  executor: TransactionalAuditExecutor;
  parsed: ParsedProjectGraph;
  rawText: string;
  fileName: string;
  nodes: GraphNode[];
}

export async function loadManifestIntoNodeRelate(
  rawText: string,
  fileName: string
): Promise<LoadedNodeRelateContext> {
  await ensureNodeRelateWasm();
  const { graph, error } = parseProjectManifest(rawText, fileName);
  if (error || !graph) {
    throw new Error(error || 'Unable to parse the supplied project manifest.');
  }

  const db = new RelateDb();
  const importScript = buildRelateImportScript(graph);
  db.begin();
  const envelopes = db.executeScript(importScript, null);
  for (const wire of envelopes) {
    const parsedEnv = parseEnvelope(wire) as Record<string, unknown>;
    if (parsedEnv.error) {
      db.rollback();
      throw new Error(String(parsedEnv.error));
    }
  }
  db.commit();

  const executor = createNodeTransactionalExecutor(db);
  const nodesRes = executor.execute(
    'MATCH (n) RETURN id(n) AS nid, labels(n) AS labels, properties(n) AS props',
    undefined,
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

  return { db, executor, parsed: graph, rawText, fileName, nodes };
}
