import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { isWasmTrap } from '@relate/relate-wasm/trap.js';
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url';
import {
  extractMatchedEntitiesFromRows,
  isRelateNodeWire,
  isRelateRelWire,
  settleGraphLayout,
  wireNodeToGraphNode,
  wireRelToGraphEdge,
} from './graphModel';
import type {
  GraphEdge,
  GraphNode,
  GraphSnapshot,
  JsonValue,
  McpToolLogEntry,
  RelateNodeWire,
  RelatePlanDocument,
  RelateQueryResult,
  RelateRelWire,
  RelateSchema,
  RelateStats,
  ScenarioDefinition,
  SessionTelemetry,
  WalCheckpoint,
} from './types';

class RelateEngineService {
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private db: RelateDb | null = null;
  private positionCache = new Map<number, GraphNode>();
  private mcpLog: McpToolLogEntry[] = [];
  private walCheckpoints: WalCheckpoint[] = [];
  private logSeq = 0;

  private telemetry: SessionTelemetry = {
    queriesExecuted: 0,
    totalWrites: 0,
    commits: 0,
    rollbacks: 0,
    lastBookmark: null,
    inTransaction: false,
    avgExecuteMs: 0,
  };
  private totalExecuteMs = 0;

  private async fetchWasmBytesWithRetry(): Promise<ArrayBuffer> {
    const candidates = [wasmUrl, '/api/relate.wasm'];
    const errors: string[] = [];

    for (const url of candidates) {
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const response = await fetch(url, {
            cache: attempt === 1 ? 'default' : 'no-store',
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} ${response.statusText}`);
          }
          const buffer = await response.arrayBuffer();
          const header = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
          const hasWasmMagic =
            buffer.byteLength > 100_000 &&
            header[0] === 0x00 &&
            header[1] === 0x61 &&
            header[2] === 0x73 &&
            header[3] === 0x6d;

          if (!hasWasmMagic) {
            throw new Error(
              `Invalid or truncated WASM payload (${buffer.byteLength} bytes) from ${url}`
            );
          }
          return buffer;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${url} (attempt ${attempt}): ${msg}`);
          if (attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 400));
          }
        }
      }
    }

    throw new Error(
      `Failed to load Relate WebAssembly engine after retries. ${errors[errors.length - 1] ?? ''}`
    );
  }

  isReady(): boolean {
    return this.initialized && this.db !== null;
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized && this.db) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        try {
          const wasmBytes = await this.fetchWasmBytesWithRetry();
          await init({ module_or_path: wasmBytes });
          this.db = new RelateDb();
          this.db.setStatementTimeout(5000);
          this.initialized = true;
        } catch (err) {
          this.initPromise = null;
          this.initialized = false;
          this.db = null;
          throw err;
        }
      })();
    }
    await this.initPromise;
  }

  private getDb(): RelateDb {
    if (!this.db) {
      throw new Error('Relate WASM database is not initialized.');
    }
    return this.db;
  }

  private recoverIfTrapped(err: unknown): never {
    if (isWasmTrap(err)) {
      this.db = new RelateDb();
      this.db.setStatementTimeout(5000);
      this.telemetry.inTransaction = false;
    }
    throw err;
  }

  private recordMcp(entry: Omit<McpToolLogEntry, 'id' | 'timestamp'>): void {
    this.logSeq += 1;
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    this.mcpLog = [
      {
        id: `mcp-${this.logSeq}`,
        timestamp: ts,
        ...entry,
      },
      ...this.mcpLog,
    ].slice(0, 24);
  }

  getMcpLog(): McpToolLogEntry[] {
    return [...this.mcpLog];
  }

  getWalCheckpoints(): WalCheckpoint[] {
    return [...this.walCheckpoints];
  }

  private recordWalCheckpoint(bookmark: string | null, action: string): void {
    if (!bookmark) return;
    const snap = this.getFullGraph(false);
    const now = new Date();
    this.walCheckpoints = [
      {
        id: `wal-${Date.now()}-${this.walCheckpoints.length}`,
        bookmark,
        timestamp: now.toTimeString().slice(0, 8),
        action,
        nodeCount: snap.nodes.length,
        edgeCount: snap.edges.length,
      },
      ...this.walCheckpoints,
    ].slice(0, 16);
  }

  getTelemetry(): SessionTelemetry {
    return { ...this.telemetry };
  }

  execute(
    query: string,
    params?: Record<string, unknown> | null,
    options?: { readOnly?: boolean; silentTelemetry?: boolean }
  ): RelateQueryResult {
    const db = this.getDb();
    const paramsJson = params ? JSON.stringify(params) : null;
    const execOptions = options?.readOnly ? { readOnly: true } : null;

    try {
      const wireText = db.execute(query, paramsJson, execOptions);
      const env = parseEnvelope(wireText) as Record<string, unknown>;
      const rows = (Array.isArray(env.rows) ? env.rows : []) as Array<
        Record<string, JsonValue>
      >;
      const columns = Array.isArray(env.columns) ? (env.columns as string[]) : [];
      const columnTypes = Array.isArray(env.columnTypes)
        ? (env.columnTypes as string[])
        : [];
      const stats = (env.stats ?? {}) as RelateStats;
      const elapsedMs = typeof env.elapsed_ms === 'number' ? env.elapsed_ms : 0;
      const parseMs = typeof env.parse_ms === 'number' ? env.parse_ms : 0;
      const planMs = typeof env.plan_ms === 'number' ? env.plan_ms : 0;
      const executeMs = typeof env.execute_ms === 'number' ? env.execute_ms : 0;
      const planCache = typeof env.plan_cache === 'string' ? env.plan_cache : 'miss';
      const error = typeof env.error === 'string' ? env.error : null;

      if (!options?.silentTelemetry) {
        this.telemetry.queriesExecuted += 1;
        this.totalExecuteMs += executeMs || elapsedMs;
        this.telemetry.avgExecuteMs =
          this.totalExecuteMs / Math.max(1, this.telemetry.queriesExecuted);
        const writes =
          Number(stats.nodes_created ?? 0) +
          Number(stats.relationships_created ?? 0) +
          Number(stats.properties_set ?? 0);
        if (writes > 0) {
          this.telemetry.totalWrites += writes;
        }
        this.recordMcp({
          tool: 'relate.execute_cypher',
          readOnly: Boolean(options?.readOnly),
          summary: error
            ? `Error: ${error.slice(0, 72)}`
            : `${rows.length} rows · ${writes} writes`,
          cypher: query.trim(),
          durationMs: executeMs || elapsedMs,
          rowCount: rows.length,
          error,
        });
      }

      const matched = extractMatchedEntitiesFromRows(rows);

      return {
        query,
        columns,
        columnTypes,
        rows,
        stats,
        elapsedMs,
        parseMs,
        planMs,
        executeMs,
        planCache,
        error,
        matchedNodeIds: matched.nodeIds,
        matchedEdgeIds: matched.edgeIds,
        hopOrder: matched.hopOrder,
      };
    } catch (err) {
      this.recoverIfTrapped(err);
    }
  }

  classify(query: string, params?: Record<string, unknown> | null): RelateQueryResult {
    const db = this.getDb();
    const paramsJson = params ? JSON.stringify(params) : null;
    try {
      const wireText = db.classify(query, paramsJson);
      const env = parseEnvelope(wireText) as Record<string, unknown>;
      return {
        query,
        columns: [],
        columnTypes: [],
        rows: [],
        stats: {},
        elapsedMs: typeof env.elapsed_ms === 'number' ? env.elapsed_ms : 0,
        parseMs: typeof env.parse_ms === 'number' ? env.parse_ms : 0,
        planMs: typeof env.plan_ms === 'number' ? env.plan_ms : 0,
        executeMs: typeof env.execute_ms === 'number' ? env.execute_ms : 0,
        planCache: typeof env.plan_cache === 'string' ? env.plan_cache : 'bypassed',
        error: typeof env.error === 'string' ? env.error : null,
        queryType: typeof env.queryType === 'string' ? env.queryType : undefined,
        plan: (env.plan as RelatePlanDocument | null) ?? null,
        matchedNodeIds: [],
        matchedEdgeIds: [],
        hopOrder: [],
      };
    } catch (err) {
      this.recoverIfTrapped(err);
    }
  }

  /**
   * Executes a multi-statement .cypher script atomically inside Relate WASM.
   */
  importCypherScript(script: string): { statementsRun: number; error: string | null; bookmark: string | null } {
    const db = this.getDb();
    const trimmed = script.trim();
    if (!trimmed) {
      return { statementsRun: 0, error: 'Script is empty.', bookmark: null };
    }

    const wasInTx = this.telemetry.inTransaction;
    const t0 = performance.now();
    try {
      if (!wasInTx) {
        db.begin();
      }
      const envelopes = db.executeScript(trimmed, null);
      for (const wire of envelopes) {
        const parsed = parseEnvelope(wire);
        if (parsed.error) {
          if (!wasInTx) db.rollback();
          this.recordMcp({
            tool: 'relate.import_script',
            readOnly: false,
            summary: `Import rolled back: ${parsed.error.slice(0, 64)}`,
            durationMs: performance.now() - t0,
            error: parsed.error,
          });
          return { statementsRun: envelopes.length, error: parsed.error, bookmark: null };
        }
      }
      let bookmark: string | null = null;
      if (!wasInTx) {
        bookmark = db.commit() ?? null;
        if (bookmark) {
          this.telemetry.lastBookmark = bookmark;
          this.telemetry.commits += 1;
          this.recordWalCheckpoint(bookmark, `Imported ${envelopes.length} Cypher statement(s)`);
        }
      }
      this.recordMcp({
        tool: 'relate.import_script',
        readOnly: false,
        summary: `Imported ${envelopes.length} Cypher statement(s)`,
        durationMs: performance.now() - t0,
        bookmark,
      });
      return { statementsRun: envelopes.length, error: null, bookmark };
    } catch (err) {
      if (!wasInTx) {
        try {
          db.rollback();
        } catch {
          // Ignore rollback failure
        }
      }
      this.recoverIfTrapped(err);
    }
  }

  beginTransaction(): void {
    const db = this.getDb();
    if (this.telemetry.inTransaction) {
      return;
    }
    const t0 = performance.now();
    db.begin();
    this.telemetry.inTransaction = true;
    this.recordMcp({
      tool: 'relate.begin_tx',
      readOnly: false,
      summary: 'Opened explicit ACID transaction boundary',
      durationMs: performance.now() - t0,
    });
  }

  commitTransaction(actionLabel = 'Committed explicit ACID transaction'): string | null {
    const db = this.getDb();
    if (!this.telemetry.inTransaction) {
      return this.telemetry.lastBookmark;
    }
    const t0 = performance.now();
    const bookmark = db.commit() ?? null;
    this.telemetry.inTransaction = false;
    this.telemetry.commits += 1;
    if (bookmark) {
      this.telemetry.lastBookmark = bookmark;
      this.recordWalCheckpoint(bookmark, actionLabel);
    }
    this.recordMcp({
      tool: 'relate.commit_tx',
      readOnly: false,
      summary: `Committed atomically (${bookmark ?? 'no-op'})`,
      durationMs: performance.now() - t0,
      bookmark,
    });
    return bookmark;
  }

  rollbackTransaction(): void {
    const db = this.getDb();
    if (!this.telemetry.inTransaction) {
      return;
    }
    const t0 = performance.now();
    db.rollback();
    this.telemetry.inTransaction = false;
    this.telemetry.rollbacks += 1;
    this.recordMcp({
      tool: 'relate.rollback_tx',
      readOnly: false,
      summary: 'Rolled back uncommitted writes cleanly',
      durationMs: performance.now() - t0,
    });
  }

  resetToEmpty(): GraphSnapshot {
    const db = this.getDb();
    if (this.telemetry.inTransaction) {
      try {
        db.rollback();
      } catch {
        // Ignore if already rolled back
      }
      this.telemetry.inTransaction = false;
    }
    db.reset();
    this.positionCache.clear();
    this.walCheckpoints = [];
    this.telemetry.lastBookmark = null;
    return { nodes: [], edges: [] };
  }

  resetAndSeed(scenario: ScenarioDefinition): GraphSnapshot {
    const db = this.getDb();
    if (this.telemetry.inTransaction) {
      try {
        db.rollback();
      } catch {
        // Ignore if already rolled back
      }
      this.telemetry.inTransaction = false;
    }
    db.reset();
    this.positionCache.clear();
    this.walCheckpoints = [];

    db.begin();
    for (const stmt of scenario.seedStatements) {
      const res = this.execute(stmt, null, { silentTelemetry: true });
      if (res.error) {
        db.rollback();
        throw new Error(`Scenario seed failed: ${res.error}`);
      }
    }
    const bookmark = db.commit() ?? null;
    if (bookmark) {
      this.telemetry.lastBookmark = bookmark;
      this.recordWalCheckpoint(bookmark, `Seeded ${scenario.shortTitle}`);
    }

    const snapshot = this.getFullGraph(true);
    return snapshot;
  }

  restoreFromCypherScript(script: string, label: string): GraphSnapshot | null {
    const db = this.getDb();
    const trimmed = script.trim();
    if (!trimmed) return null;
    if (this.telemetry.inTransaction) {
      try {
        db.rollback();
      } catch {
        // Ignore rollback failure
      }
      this.telemetry.inTransaction = false;
    }
    db.reset();
    this.positionCache.clear();
    db.begin();
    try {
      const envelopes = db.executeScript(trimmed, null);
      for (const wire of envelopes) {
        const parsed = parseEnvelope(wire);
        if (parsed.error) {
          db.rollback();
          return null;
        }
      }
      const bookmark = db.commit() ?? null;
      if (bookmark) {
        this.telemetry.lastBookmark = bookmark;
        this.recordWalCheckpoint(bookmark, `Restored saved ${label}`);
      }
      return this.getFullGraph(true);
    } catch {
      try {
        db.rollback();
      } catch {
        // Ignore rollback failure
      }
      return null;
    }
  }

  findConnectingPaths(fromUid: string, toUid: string, maxHops = 4): RelateQueryResult {
    const safeHops = Math.max(1, Math.min(5, Math.floor(maxHops)));
    const q = `MATCH p = (a {id: $fromUid})-[*1..${safeHops}]-(b {id: $toUid}) RETURN p LIMIT 6`;
    return this.execute(q, { fromUid, toUid }, { readOnly: true });
  }

  getFullGraph(reSettle = false): GraphSnapshot {
    const nodeRes = this.execute('MATCH (n) RETURN n', null, {
      readOnly: true,
      silentTelemetry: true,
    });
    const relRes = this.execute('MATCH ()-[r]->() RETURN r', null, {
      readOnly: true,
      silentTelemetry: true,
    });

    const wireNodes: RelateNodeWire[] = (nodeRes.rows.map((row) => row.n) as unknown[]).filter(
      isRelateNodeWire
    );
    const wireRels: RelateRelWire[] = (relRes.rows.map((row) => row.r) as unknown[]).filter(
      isRelateRelWire
    );

    const nodes: GraphNode[] = wireNodes.map((wire, idx) => {
      const cached = this.positionCache.get(wire.id);
      return wireNodeToGraphNode(wire, cached, idx, wireNodes.length);
    });

    const edges: GraphEdge[] = wireRels.map(wireRelToGraphEdge);

    const hasNewNodes = wireNodes.some((w) => !this.positionCache.has(w.id));
    if (reSettle || hasNewNodes) {
      settleGraphLayout(nodes, edges, reSettle ? 170 : 60);
    }

    this.positionCache.clear();
    for (const n of nodes) {
      this.positionCache.set(n.internalId, n);
    }

    return { nodes, edges };
  }

  syncNodePositions(nodes: GraphNode[]): void {
    for (const n of nodes) {
      this.positionCache.set(n.internalId, { ...n });
    }
  }

  getSchema(): RelateSchema {
    const snapshot = this.getFullGraph(false);
    const labelCounts = new Map<string, number>();
    const relCounts = new Map<string, number>();
    const propKeys = new Set<string>();
    const sampleNames: Record<string, string[]> = {};

    for (const node of snapshot.nodes) {
      for (const lbl of node.labels) {
        labelCounts.set(lbl, (labelCounts.get(lbl) ?? 0) + 1);
        if (!sampleNames[lbl]) sampleNames[lbl] = [];
        if (sampleNames[lbl].length < 4) {
          sampleNames[lbl].push(node.name);
        }
      }
      for (const key of Object.keys(node.properties)) {
        propKeys.add(key);
      }
    }

    for (const edge of snapshot.edges) {
      relCounts.set(edge.type, (relCounts.get(edge.type) ?? 0) + 1);
      for (const key of Object.keys(edge.properties)) {
        propKeys.add(key);
      }
    }

    return {
      labels: Array.from(labelCounts.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count),
      relationshipTypes: Array.from(relCounts.entries())
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count),
      propertyKeys: Array.from(propKeys).sort(),
      sampleNames,
    };
  }

  /**
   * Runs a callback against a brand-new, isolated in-memory RelateDb WASM instance
   * loaded with `importScript` — used by browser Release Diff so the user's active
   * Project Map graph is never modified or disturbed.
   */
  runOnIsolatedGraph<T>(
    importScript: string,
    fn: (executor: {
      execute: (
        query: string,
        params?: Record<string, unknown> | null,
        options?: { readOnly?: boolean; silentTelemetry?: boolean }
      ) => RelateQueryResult;
    }) => T
  ): T {
    if (!this.initialized) {
      throw new Error('Relate WASM database is not initialized.');
    }
    const isoDb = new RelateDb();
    isoDb.setStatementTimeout(5000);
    isoDb.begin();
    const envelopes = isoDb.executeScript(importScript.trim(), null);
    for (const wire of envelopes) {
      const env = parseEnvelope(wire) as Record<string, unknown>;
      if (env.error) {
        isoDb.rollback();
        throw new Error(String(env.error));
      }
    }
    isoDb.commit();

    const executor = {
      execute: (
        query: string,
        params?: Record<string, unknown> | null,
        options?: { readOnly?: boolean; silentTelemetry?: boolean }
      ): RelateQueryResult => {
        const wireText = isoDb.execute(
          query,
          params ? JSON.stringify(params) : null,
          options?.readOnly ? { readOnly: true } : null
        );
        const env = parseEnvelope(wireText) as Record<string, unknown>;
        const rows = (Array.isArray(env.rows) ? env.rows : []) as Array<
          Record<string, JsonValue>
        >;
        const matched = extractMatchedEntitiesFromRows(rows);
        return {
          query,
          columns: Array.isArray(env.columns) ? (env.columns as string[]) : [],
          columnTypes: [],
          rows,
          stats: {},
          elapsedMs: typeof env.elapsed_ms === 'number' ? env.elapsed_ms : 0,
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

    try {
      return fn(executor);
    } finally {
      isoDb.reset();
    }
  }
}

export const relateEngine = new RelateEngineService();

