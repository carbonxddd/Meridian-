import type {
  GraphEdge,
  GraphNode,
  GraphSnapshot,
  JsonValue,
  RelateNodeWire,
  RelatePlanOperator,
  RelateRelWire,
  TransactionDiff,
} from './types';

export function isRelateNodeWire(value: unknown): value is RelateNodeWire {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>).kind === 'node' &&
    typeof (value as Record<string, unknown>).id === 'number' &&
    Array.isArray((value as Record<string, unknown>).labels)
  );
}

export function isRelateRelWire(value: unknown): value is RelateRelWire {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>).kind === 'relationship' &&
    typeof (value as Record<string, unknown>).id === 'number' &&
    typeof (value as Record<string, unknown>).start_node === 'number' &&
    typeof (value as Record<string, unknown>).end_node === 'number'
  );
}

export function wireNodeToGraphNode(
  wire: RelateNodeWire,
  existing?: GraphNode,
  index = 0,
  total = 1
): GraphNode {
  const props = wire.properties ?? {};
  const rawName = props.name ?? props.title ?? props.code ?? props.id ?? `#${wire.id}`;
  const rawUid = props.id ?? `node-${wire.id}`;
  const primaryLabel = wire.labels[0] ?? 'Entity';

  // Deterministic initial placement on a clean golden-angle spiral so graphs never start collapsed or random
  const angle = index * 2.399963229728653;
  const radius = total <= 1 ? 0 : 90 + Math.sqrt(index + 1) * 58;

  return {
    internalId: wire.id,
    uid: String(rawUid),
    name: String(rawName),
    labels: wire.labels,
    primaryLabel,
    properties: props,
    x: existing ? existing.x : Math.cos(angle) * radius,
    y: existing ? existing.y : Math.sin(angle) * radius,
    vx: existing ? existing.vx : 0,
    vy: existing ? existing.vy : 0,
    pinned: existing?.pinned ?? false,
  };
}

export function wireRelToGraphEdge(wire: RelateRelWire): GraphEdge {
  return {
    internalId: wire.id,
    type: wire.type,
    sourceId: wire.start_node,
    targetId: wire.end_node,
    properties: wire.properties ?? {},
  };
}

/**
 * Recursively extracts all Relate nodes, relationships, and ordered hop sequences
 * from arbitrary Cypher query rows (supporting direct nodes, edges, lists, and PATH arrays).
 */
export function extractMatchedEntitiesFromRows(
  rows: Array<Record<string, JsonValue>>
): {
  nodeIds: number[];
  edgeIds: number[];
  hopOrder: number[];
} {
  const nodeSet = new Set<number>();
  const edgeSet = new Set<number>();
  const hopOrder: number[] = [];

  const visit = (val: unknown) => {
    if (isRelateNodeWire(val)) {
      if (!nodeSet.has(val.id)) {
        nodeSet.add(val.id);
        hopOrder.push(val.id);
      }
      return;
    }
    if (isRelateRelWire(val)) {
      edgeSet.add(val.id);
      if (!nodeSet.has(val.start_node)) {
        nodeSet.add(val.start_node);
        hopOrder.push(val.start_node);
      }
      if (!nodeSet.has(val.end_node)) {
        nodeSet.add(val.end_node);
        hopOrder.push(val.end_node);
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        visit(item);
      }
      return;
    }
    if (typeof val === 'object' && val !== null) {
      for (const nested of Object.values(val)) {
        visit(nested);
      }
    }
  };

  for (const row of rows) {
    visit(row);
  }

  return {
    nodeIds: Array.from(nodeSet),
    edgeIds: Array.from(edgeSet),
    hopOrder,
  };
}

export function computeTransactionDiff(
  baseline: GraphSnapshot | null,
  current: GraphSnapshot
): TransactionDiff {
  if (!baseline) {
    return {
      addedNodeIds: [],
      addedEdgeIds: [],
      removedNodeIds: [],
      removedEdgeIds: [],
    };
  }

  const baseNodes = new Set(baseline.nodes.map((n) => n.internalId));
  const curNodes = new Set(current.nodes.map((n) => n.internalId));
  const baseEdges = new Set(baseline.edges.map((e) => e.internalId));
  const curEdges = new Set(current.edges.map((e) => e.internalId));

  return {
    addedNodeIds: current.nodes
      .filter((n) => !baseNodes.has(n.internalId))
      .map((n) => n.internalId),
    removedNodeIds: baseline.nodes
      .filter((n) => !curNodes.has(n.internalId))
      .map((n) => n.internalId),
    addedEdgeIds: current.edges
      .filter((e) => !baseEdges.has(e.internalId))
      .map((e) => e.internalId),
    removedEdgeIds: baseline.edges
      .filter((e) => !curEdges.has(e.internalId))
      .map((e) => e.internalId),
  };
}

export interface FlattenedPlanRow {
  depth: number;
  operator: string;
  details: string;
  estimatedRows: number | null;
  provenance: string | null;
}

export function flattenPlanTree(
  root: RelatePlanOperator | undefined | null,
  depth = 0
): FlattenedPlanRow[] {
  if (!root) return [];
  const rows: FlattenedPlanRow[] = [
    {
      depth,
      operator: root.operator,
      details: root.details ?? '',
      estimatedRows: root.estimated_rows ?? null,
      provenance: root.estimate_provenance ?? null,
    },
  ];
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      rows.push(...flattenPlanTree(child, depth + 1));
    }
  }
  return rows;
}

/**
 * Deterministic force-directed layout step (Coulomb repulsion + Hooke spring attraction + center gravity).
 * Pure function mutating node positions in place for high-FPS Canvas rendering, with guaranteed finite bounds.
 */
export function stepForceLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options?: {
    repulsion?: number;
    springLength?: number;
    springStrength?: number;
    gravity?: number;
    damping?: number;
    maxSpeed?: number;
    bounds?: number;
  }
): number {
  const repulsion = options?.repulsion ?? 19500;
  const springLength = options?.springLength ?? 205;
  const springStrength = options?.springStrength ?? 0.032;
  const gravity = options?.gravity ?? 0.012;
  const damping = options?.damping ?? 0.82;
  const maxSpeed = options?.maxSpeed ?? 18;
  const boundsX = (options?.bounds ?? 580) * 1.25;
  const boundsY = (options?.bounds ?? 580) * 0.82;

  if (nodes.length === 0) return 0;

  const byId = new Map<number, GraphNode>();
  for (const node of nodes) {
    byId.set(node.internalId, node);
  }

  // Pairwise repulsion + minimum node-to-node separation so labels never collide
  const minSpacing = 118;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distSq = dx * dx + dy * dy;
      if (distSq < 1) {
        dx = ((i + 1) % 3) - 1 || 0.7;
        dy = ((j + 1) % 3) - 1 || -0.7;
        distSq = dx * dx + dy * dy;
      }
      const dist = Math.sqrt(distSq);
      let force = Math.min(repulsion / distSq, 16);
      if (dist < minSpacing) {
        force += (minSpacing - dist) * 0.16;
      }
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      if (!a.pinned) {
        a.vx -= fx;
        a.vy -= fy;
      }
      if (!b.pinned) {
        b.vx += fx;
        b.vy += fy;
      }
    }
  }

  // Spring attraction along edges
  for (const edge of edges) {
    const src = byId.get(edge.sourceId);
    const dst = byId.get(edge.targetId);
    if (!src || !dst || src === dst) continue;

    const dx = dst.x - src.x;
    const dy = dst.y - src.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const displacement = dist - springLength;
    const force = displacement * springStrength;
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;

    if (!src.pinned) {
      src.vx += fx;
      src.vy += fy;
    }
    if (!dst.pinned) {
      dst.vx -= fx;
      dst.vy -= fy;
    }
  }

  // Gentle widescreen center gravity + velocity integration
  let totalKinetic = 0;
  for (const node of nodes) {
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    node.vx += -node.x * (gravity * 0.78);
    node.vy += -node.y * (gravity * 1.15);
    node.vx *= damping;
    node.vy *= damping;

    const speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy);
    if (speed > maxSpeed) {
      node.vx = (node.vx / speed) * maxSpeed;
      node.vy = (node.vy / speed) * maxSpeed;
    }

    node.x = Math.max(-boundsX, Math.min(boundsX, node.x + node.vx));
    node.y = Math.max(-boundsY, Math.min(boundsY, node.y + node.vy));
    totalKinetic += speed;
  }

  return totalKinetic / nodes.length;
}

export function settleGraphLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  iterations = 140
): void {
  for (let i = 0; i < iterations; i++) {
    const energy = stepForceLayout(nodes, edges);
    if (energy < 0.08 && i > 30) break;
  }
}

export function sanitizeIdentifier(input: string, fallback: string): string {
  const cleaned = input.trim().replace(/[^A-Za-z0-9_]/g, '_');
  if (!cleaned || /^[0-9]/.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export function formatCypherValue(val: JsonValue): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  if (typeof val === 'bigint') return val.toString();
  if (Array.isArray(val)) {
    return `[${val.map((item) => formatCypherValue(item)).join(', ')}]`;
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val)
      .map(([k, v]) => `${sanitizeIdentifier(k, 'prop')}: ${formatCypherValue(v)}`)
      .join(', ');
    return `{${entries}}`;
  }
  return JSON.stringify(String(val));
}

/**
 * Generates a portable Cypher 25 script that reproduces the exact live Relate database
 * and can be piped directly into the `relate` CLI (`relate < export.cypher`).
 */
export function exportGraphToCypher(snapshot: GraphSnapshot, title: string): string {
  const safeTitle = String(title ?? 'Project')
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, 200);
  const lines: string[] = [
    `// Exported from Meridian — Relate Connected Context Studio`,
    `// Scenario: ${safeTitle}`,
    `// Nodes: ${snapshot.nodes.length} | Relationships: ${snapshot.edges.length}`,
    '',
  ];

  const varByInternalId = new Map<number, string>();
  snapshot.nodes.forEach((node, idx) => {
    const varName = `n${idx}`;
    varByInternalId.set(node.internalId, varName);
    const labelStr = node.labels
      .map((l) => `:${sanitizeIdentifier(l, 'Entity')}`)
      .join('');
    const propEntries = Object.entries(node.properties)
      .map(([k, v]) => `${sanitizeIdentifier(k, 'prop')}: ${formatCypherValue(v)}`)
      .join(', ');
    lines.push(`CREATE (${varName}${labelStr} {${propEntries}})`);
  });

  if (snapshot.edges.length > 0) {
    lines.push('');
  }

  snapshot.edges.forEach((edge) => {
    const srcVar = varByInternalId.get(edge.sourceId);
    const dstVar = varByInternalId.get(edge.targetId);
    if (!srcVar || !dstVar) return;
    const relType = sanitizeIdentifier(edge.type, 'RELATED_TO');
    const propEntries = Object.entries(edge.properties)
      .map(([k, v]) => `${sanitizeIdentifier(k, 'prop')}: ${formatCypherValue(v)}`)
      .join(', ');
    const propsClause = propEntries ? ` {${propEntries}}` : '';
    lines.push(`CREATE (${srcVar})-[:${relType}${propsClause}]->(${dstVar})`);
  });

  lines.push(';');
  return lines.join('\n');
}

export function formatCellValue(val: JsonValue): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'bigint') return val.toString();
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isInteger(val) ? String(val) : val.toFixed(2);
  if (typeof val === 'string') return val;
  if (isRelateNodeWire(val)) {
    const label = val.labels[0] ?? 'Node';
    const name = val.properties.name ?? val.properties.id ?? `#${val.id}`;
    return `(:${label} ${String(name)})`;
  }
  if (isRelateRelWire(val)) {
    return `[:${val.type}]`;
  }
  if (Array.isArray(val)) {
    if (val.length > 0 && isRelateNodeWire(val[0])) {
      return val
        .map((part) => {
          if (isRelateNodeWire(part)) {
            return String(part.properties.name ?? part.properties.id ?? `#${part.id}`);
          }
          if (isRelateRelWire(part)) {
            return `-[:${part.type}]->`;
          }
          return formatCellValue(part);
        })
        .join(' ');
    }
    return `[${val.map((v) => formatCellValue(v)).join(', ')}]`;
  }
  return JSON.stringify(val);
}

export const LABEL_PALETTE: Record<
  string,
  { fill: string; stroke: string; text: string; darkFill: string; darkStroke: string }
> = {
  Service: {
    fill: '#F4E6D2',
    stroke: '#6E473B',
    text: '#291C0E',
    darkFill: '#3B251B',
    darkStroke: '#E1D4C2',
  },
  Database: {
    fill: '#E8DDD0',
    stroke: '#291C0E',
    text: '#291C0E',
    darkFill: '#291C0E',
    darkStroke: '#BEB5A9',
  },
  Incident: {
    fill: '#FCE8E6',
    stroke: '#B91C1C',
    text: '#7F1D1D',
    darkFill: '#471212',
    darkStroke: '#F87171',
  },
  ADR: {
    fill: '#FAF0D7',
    stroke: '#B45309',
    text: '#78350F',
    darkFill: '#3F2508',
    darkStroke: '#FBBF24',
  },
  CustomerTier: {
    fill: '#F2DFD5',
    stroke: '#8A4F3D',
    text: '#4A2318',
    darkFill: '#422319',
    darkStroke: '#D6A896',
  },
  Owner: {
    fill: '#E5DFD7',
    stroke: '#5C493C',
    text: '#291C0E',
    darkFill: '#2E241C',
    darkStroke: '#BEB5A9',
  },
  Agent: {
    fill: '#EFE3D5',
    stroke: '#8E6B53',
    text: '#291C0E',
    darkFill: '#3D2C1E',
    darkStroke: '#D9C2AC',
  },
  Finding: {
    fill: '#F6E2D3',
    stroke: '#B4532A',
    text: '#6B2D14',
    darkFill: '#472112',
    darkStroke: '#E69973',
  },
  Mitigation: {
    fill: '#E6F2EC',
    stroke: '#2E6F5E',
    text: '#1A4A3E',
    darkFill: '#103028',
    darkStroke: '#6EE7B7',
  },
  Person: {
    fill: '#F4E6D2',
    stroke: '#6E473B',
    text: '#291C0E',
    darkFill: '#3B251B',
    darkStroke: '#E1D4C2',
  },
  ShellEntity: {
    fill: '#FAF0D7',
    stroke: '#B45309',
    text: '#78350F',
    darkFill: '#3F2508',
    darkStroke: '#FBBF24',
  },
  BankAccount: {
    fill: '#E8DDD0',
    stroke: '#291C0E',
    text: '#291C0E',
    darkFill: '#291C0E',
    darkStroke: '#BEB5A9',
  },
  Jurisdiction: {
    fill: '#E5DFD7',
    stroke: '#5C493C',
    text: '#291C0E',
    darkFill: '#2E241C',
    darkStroke: '#BEB5A9',
  },
  Alert: {
    fill: '#FCE8E6',
    stroke: '#B91C1C',
    text: '#7F1D1D',
    darkFill: '#471212',
    darkStroke: '#F87171',
  },
  PatientCohort: {
    fill: '#F4E6D2',
    stroke: '#6E473B',
    text: '#291C0E',
    darkFill: '#3B251B',
    darkStroke: '#E1D4C2',
  },
  Gene: {
    fill: '#FCE8E6',
    stroke: '#B91C1C',
    text: '#7F1D1D',
    darkFill: '#471212',
    darkStroke: '#F87171',
  },
  Pathway: {
    fill: '#F6E2D3',
    stroke: '#B4532A',
    text: '#6B2D14',
    darkFill: '#472112',
    darkStroke: '#E69973',
  },
  Compound: {
    fill: '#E6F2EC',
    stroke: '#2E6F5E',
    text: '#1A4A3E',
    darkFill: '#103028',
    darkStroke: '#6EE7B7',
  },
  ClinicalTrial: {
    fill: '#F2DFD5',
    stroke: '#8A4F3D',
    text: '#4A2318',
    darkFill: '#422319',
    darkStroke: '#D6A896',
  },
  Guideline: {
    fill: '#E5DFD7',
    stroke: '#5C493C',
    text: '#291C0E',
    darkFill: '#2E241C',
    darkStroke: '#BEB5A9',
  },
  File: {
    fill: '#F4E6D2',
    stroke: '#6E473B',
    text: '#291C0E',
    darkFill: '#3B251B',
    darkStroke: '#E1D4C2',
  },
  Commit: {
    fill: '#F2DFD5',
    stroke: '#8A4F3D',
    text: '#4A2318',
    darkFill: '#422319',
    darkStroke: '#D6A896',
  },
  PullRequest: {
    fill: '#FCE8E6',
    stroke: '#B91C1C',
    text: '#7F1D1D',
    darkFill: '#471212',
    darkStroke: '#F87171',
  },
  TestSuite: {
    fill: '#E6F2EC',
    stroke: '#2E6F5E',
    text: '#1A4A3E',
    darkFill: '#103028',
    darkStroke: '#6EE7B7',
  },
  Claim: {
    fill: '#FAF0D7',
    stroke: '#B45309',
    text: '#78350F',
    darkFill: '#3F2508',
    darkStroke: '#FBBF24',
  },
  Source: {
    fill: '#E6F2EC',
    stroke: '#2E6F5E',
    text: '#1A4A3E',
    darkFill: '#103028',
    darkStroke: '#6EE7B7',
  },
  Decision: {
    fill: '#F2DFD5',
    stroke: '#8A4F3D',
    text: '#4A2318',
    darkFill: '#422319',
    darkStroke: '#D6A896',
  },
  YourApp: {
    fill: '#291C0E',
    stroke: '#6E473B',
    text: '#F4E6D2',
    darkFill: '#6E473B',
    darkStroke: '#F4E6D2',
  },
  SafeLibrary: {
    fill: '#F4E6D2',
    stroke: '#6E473B',
    text: '#291C0E',
    darkFill: '#3B251B',
    darkStroke: '#E1D4C2',
  },
  ReviewLicense: {
    fill: '#FAF0D7',
    stroke: '#B45309',
    text: '#78350F',
    darkFill: '#3F2508',
    darkStroke: '#FBBF24',
  },
  StrictLicense: {
    fill: '#FCE8E6',
    stroke: '#B91C1C',
    text: '#7F1D1D',
    darkFill: '#471212',
    darkStroke: '#F87171',
  },
  UnlistedLicense: {
    fill: '#E5DFD7',
    stroke: '#5C493C',
    text: '#291C0E',
    darkFill: '#2E241C',
    darkStroke: '#BEB5A9',
  },
};

export function getLabelColor(label: string) {
  return (
    LABEL_PALETTE[label] ?? {
      fill: '#F4E6D2',
      stroke: '#6E473B',
      text: '#291C0E',
      darkFill: '#3B251B',
      darkStroke: '#E1D4C2',
    }
  );
}
