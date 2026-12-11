import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTransactionDiff,
  exportGraphToCypher,
  extractMatchedEntitiesFromRows,
  flattenPlanTree,
  sanitizeIdentifier,
  settleGraphLayout,
  wireNodeToGraphNode,
  wireRelToGraphEdge,
} from './graphModel';
import type { GraphSnapshot, JsonValue } from './types';

test('extractMatchedEntitiesFromRows extracts nodes, relationships, and paths in hop order', () => {
  const rows: Array<Record<string, JsonValue>> = [
    {
      p: [
        { kind: 'node', id: 10, labels: ['Incident'], properties: { name: 'INC-409' } },
        {
          kind: 'relationship',
          id: 100,
          type: 'TRIGGERED_BY',
          start_node: 10,
          end_node: 20,
          properties: {},
        },
        { kind: 'node', id: 20, labels: ['Database'], properties: { name: 'AuthTokenCache' } },
      ],
    },
  ];

  const extracted = extractMatchedEntitiesFromRows(rows);
  assert.deepEqual(extracted.nodeIds, [10, 20]);
  assert.deepEqual(extracted.edgeIds, [100]);
  assert.deepEqual(extracted.hopOrder, [10, 20]);
});

test('computeTransactionDiff identifies uncommitted added and removed nodes and edges', () => {
  const n0 = wireNodeToGraphNode({ kind: 'node', id: 0, labels: ['Service'], properties: { name: 'A' } });
  const n1 = wireNodeToGraphNode({ kind: 'node', id: 1, labels: ['Mitigation'], properties: { name: 'M' } });
  const e0 = wireRelToGraphEdge({ kind: 'relationship', id: 5, type: 'MITIGATES', start_node: 1, end_node: 0, properties: {} });

  const baseline: GraphSnapshot = { nodes: [n0], edges: [] };
  const current: GraphSnapshot = { nodes: [n0, n1], edges: [e0] };

  const diff = computeTransactionDiff(baseline, current);
  assert.deepEqual(diff.addedNodeIds, [1]);
  assert.deepEqual(diff.addedEdgeIds, [5]);
  assert.deepEqual(diff.removedNodeIds, []);
  assert.deepEqual(diff.removedEdgeIds, []);
});

test('settleGraphLayout produces finite bounded coordinates without NaN', () => {
  const nodes = [0, 1, 2, 3].map((id, idx) =>
    wireNodeToGraphNode({ kind: 'node', id, labels: ['Service'], properties: { name: `S${id}` } }, undefined, idx, 4)
  );
  const edges = [
    wireRelToGraphEdge({ kind: 'relationship', id: 1, type: 'DEPENDS_ON', start_node: 0, end_node: 1, properties: {} }),
    wireRelToGraphEdge({ kind: 'relationship', id: 2, type: 'DEPENDS_ON', start_node: 1, end_node: 2, properties: {} }),
    wireRelToGraphEdge({ kind: 'relationship', id: 3, type: 'DEPENDS_ON', start_node: 2, end_node: 3, properties: {} }),
  ];

  settleGraphLayout(nodes, edges, 120);
  for (const node of nodes) {
    assert.equal(Number.isFinite(node.x), true);
    assert.equal(Number.isFinite(node.y), true);
    assert.equal(Math.abs(node.x) <= 750, true);
    assert.equal(Math.abs(node.y) <= 500, true);
  }
});

test('exportGraphToCypher generates valid escaped Cypher statements', () => {
  const n0 = wireNodeToGraphNode({ kind: 'node', id: 0, labels: ['Service'], properties: { id: 's1', name: 'Checkout "Primary"' } });
  const n1 = wireNodeToGraphNode({ kind: 'node', id: 1, labels: ['Database'], properties: { id: 'd1', name: 'AuthCache' } });
  const e0 = wireRelToGraphEdge({ kind: 'relationship', id: 0, type: 'DEPENDS_ON', start_node: 0, end_node: 1, properties: { critical: true } });

  const script = exportGraphToCypher({ nodes: [n0, n1], edges: [e0] }, 'Test');
  assert.match(script, /CREATE \(n0:Service \{id: "s1", name: "Checkout \\"Primary\\""\}\)/);
  assert.match(script, /CREATE \(n0\)-\[:DEPENDS_ON \{critical: true\}\]->\(n1\)/);
  assert.equal(sanitizeIdentifier('123bad-label', 'Entity'), 'Entity');
});

test('flattenPlanTree walks nested relate.plan/v1 operators in depth-first order', () => {
  const rows = flattenPlanTree({
    operator: 'ProduceResults',
    details: '2 item(s)',
    children: [
      {
        operator: 'Expand',
        details: '(a)-[:DEPENDS_ON*1..3]->(b)',
        estimated_rows: 4,
        estimate_provenance: 'measured',
        children: [],
      },
    ],
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].depth, 0);
  assert.equal(rows[1].depth, 1);
  assert.equal(rows[1].operator, 'Expand');
  assert.equal(rows[1].estimatedRows, 4);
});
