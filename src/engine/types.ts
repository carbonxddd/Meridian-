export type JsonPrimitive = string | number | boolean | null | bigint;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface RelateNodeWire {
  kind: 'node';
  id: number;
  labels: string[];
  properties: Record<string, JsonValue>;
}

export interface RelateRelWire {
  kind: 'relationship';
  id: number;
  type: string;
  start_node: number;
  end_node: number;
  properties: Record<string, JsonValue>;
}

export interface GraphNode {
  internalId: number;
  uid: string;
  name: string;
  labels: string[];
  primaryLabel: string;
  properties: Record<string, JsonValue>;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinned?: boolean;
}

export interface GraphEdge {
  internalId: number;
  type: string;
  sourceId: number;
  targetId: number;
  properties: Record<string, JsonValue>;
}

export interface GraphSnapshot {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface RelatePlanOperator {
  operator: string;
  details: string;
  identifiers?: string[];
  estimated_rows?: number | null;
  estimate_provenance?: string | null;
  children?: RelatePlanOperator[];
  warnings?: string[];
}

export interface RelatePlanDocument {
  schema: string;
  profiled: boolean;
  statement: string;
  root: RelatePlanOperator;
}

export interface RelateStats {
  nodes_created?: number;
  nodes_deleted?: number;
  relationships_created?: number;
  relationships_deleted?: number;
  properties_set?: number;
  labels_added?: number;
  labels_removed?: number;
  [key: string]: number | undefined;
}

export interface RelateQueryResult {
  query: string;
  columns: string[];
  columnTypes: string[];
  rows: Array<Record<string, JsonValue>>;
  stats: RelateStats;
  elapsedMs: number;
  parseMs: number;
  planMs: number;
  executeMs: number;
  planCache: string;
  error: string | null;
  queryType?: string;
  plan?: RelatePlanDocument | null;
  matchedNodeIds: number[];
  matchedEdgeIds: number[];
  hopOrder: number[];
}

export interface RelateSchema {
  labels: Array<{ label: string; count: number }>;
  relationshipTypes: Array<{ type: string; count: number }>;
  propertyKeys: string[];
  sampleNames: Record<string, string[]>;
}

export interface TransactionDiff {
  addedNodeIds: number[];
  addedEdgeIds: number[];
  removedNodeIds: number[];
  removedEdgeIds: number[];
}

export interface CypherPreset {
  id: string;
  title: string;
  description: string;
  hops: string;
  cypher: string;
}

export interface AgentStepDefinition {
  id: string;
  agentName: string;
  role: string;
  objective: string;
  readCypher: string;
  writeCypher?: string;
  opensTransaction?: boolean;
  verifyCypher?: string;
  findingTitle: string;
  findingDetail: string;
  highlightNote: string;
}

export interface AgentStepExecution {
  stepId: string;
  agentName: string;
  role: string;
  status: 'pending' | 'running' | 'done' | 'error';
  readResult?: RelateQueryResult;
  writeResult?: RelateQueryResult;
  verifyResult?: RelateQueryResult;
  findingTitle: string;
  findingDetail: string;
  highlightNote: string;
  totalMs: number;
  openedTransaction?: boolean;
}

export interface ScenarioDefinition {
  id: 'incident' | 'codebase' | 'contradiction' | 'fincrime' | 'clinical';
  title: string;
  shortTitle: string;
  domain: string;
  tagline: string;
  promptQuestion: string;
  flatRagResponse: {
    answer: string;
    whyItFails: string;
    missedHops: string[];
  };
  connectedRelateOutcome: {
    headline: string;
    impactMetric: string;
  };
  seedStatements: string[];
  presets: CypherPreset[];
  missionSteps: AgentStepDefinition[];
  samplePasteNote: string;
}

export interface McpToolLogEntry {
  id: string;
  timestamp: string;
  tool:
    | 'relate.execute_cypher'
    | 'relate.classify_query'
    | 'relate.begin_tx'
    | 'relate.commit_tx'
    | 'relate.rollback_tx'
    | 'relate.import_script';
  readOnly: boolean;
  summary: string;
  cypher?: string;
  durationMs: number;
  rowCount?: number;
  bookmark?: string | null;
  error?: string | null;
}

export interface WalCheckpoint {
  id: string;
  bookmark: string;
  timestamp: string;
  action: string;
  nodeCount: number;
  edgeCount: number;
}

export type ActivePage = 'home' | 'studio' | 'ask' | 'cypher';
export type ActiveWorkspaceView = ActivePage;

export interface SessionTelemetry {
  queriesExecuted: number;
  totalWrites: number;
  commits: number;
  rollbacks: number;
  lastBookmark: string | null;
  inTransaction: boolean;
  avgExecuteMs: number;
}
