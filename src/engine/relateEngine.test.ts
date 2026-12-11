import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';

let wasmReady = false;

async function ensureNodeRelateWasm() {
  if (wasmReady) return;
  const wasmPath = path.resolve(
    process.cwd(),
    'node_modules/@relate/relate-wasm/relate_bg.wasm'
  );
  const wasmBytes = fs.readFileSync(wasmPath);
  await init({ module_or_path: wasmBytes });
  wasmReady = true;
}

test('empty Relate WASM workspace supports user-created nodes, relationships, multi-hop path discovery, and query classification', async () => {
  await ensureNodeRelateWasm();
  const db = new RelateDb();

  // 1. Starts completely empty (zero fake nodes)
  const initialCount = parseEnvelope(
    db.execute('MATCH (n) RETURN count(n) AS c', null, { readOnly: true })
  );
  assert.equal(initialCount.error, null);
  assert.equal(initialCount.rows[0].c, 0);

  // 2. User creates connected nodes cleanly
  db.begin();
  assert.equal(
    parseEnvelope(
      db.execute('CREATE (:Project {id: $id, name: $name})', JSON.stringify({ id: 'p-1', name: 'Launch Plan' }))
    ).error,
    null
  );
  assert.equal(
    parseEnvelope(
      db.execute('CREATE (:Task {id: $id, name: $name})', JSON.stringify({ id: 't-1', name: 'Design Review' }))
    ).error,
    null
  );
  assert.equal(
    parseEnvelope(
      db.execute('CREATE (:Person {id: $id, name: $name})', JSON.stringify({ id: 'u-1', name: 'Alex' }))
    ).error,
    null
  );
  assert.equal(
    parseEnvelope(
      db.execute(
        'MATCH (a {id: $a}), (b {id: $b}) CREATE (a)-[:INCLUDES]->(b)',
        JSON.stringify({ a: 'p-1', b: 't-1' })
      )
    ).error,
    null
  );
  assert.equal(
    parseEnvelope(
      db.execute(
        'MATCH (a {id: $a}), (b {id: $b}) CREATE (a)-[:ASSIGNED_TO]->(b)',
        JSON.stringify({ a: 't-1', b: 'u-1' })
      )
    ).error,
    null
  );
  const bookmark = db.commit();
  assert.ok(bookmark && bookmark.startsWith('relate:'));

  // 3. Classify query and verify 2-hop path from Project -> Person
  const planEnv = parseEnvelope(
    db.classify('MATCH p = (a {id: $from})-[*1..4]-(b {id: $to}) RETURN p', null)
  ) as Record<string, unknown>;
  assert.equal(planEnv.error, null);
  assert.ok(planEnv.plan);

  const pathEnv = parseEnvelope(
    db.execute(
      'MATCH p = (a {id: $from})-[*1..4]-(b {id: $to}) RETURN p LIMIT 6',
      JSON.stringify({ from: 'p-1', to: 'u-1' }),
      { readOnly: true }
    )
  );
  assert.equal(pathEnv.error, null);
  assert.ok(pathEnv.rows.length > 0, 'Multi-hop path finder should connect Project to Person across Task');
});

test('ACID transactions cleanly rollback speculative edits and persist committed edits', async () => {
  await ensureNodeRelateWasm();
  const db = new RelateDb();

  // Seed one user node
  db.begin();
  db.execute('CREATE (:Idea {id: "i-1", name: "Core Idea"})', null);
  db.commit();

  // Open speculative tx, add a draft node, then roll back
  db.begin();
  const draftRes = parseEnvelope(
    db.execute('CREATE (:Idea {id: "i-draft", name: "Temporary Draft"})', null)
  );
  assert.equal(draftRes.error, null);

  const duringTx = parseEnvelope(
    db.execute('MATCH (n) RETURN count(n) AS c', null, { readOnly: true })
  );
  assert.equal(duringTx.rows[0].c, 2);

  db.rollback();

  const afterRollback = parseEnvelope(
    db.execute('MATCH (n) RETURN count(n) AS c', null, { readOnly: true })
  );
  assert.equal(afterRollback.rows[0].c, 1);

  // Open tx, commit a second node, verify persistence
  db.begin();
  db.execute('CREATE (:Note {id: "n-1", name: "Saved Note"})', null);
  const commitBookmark = db.commit();
  assert.ok(commitBookmark && commitBookmark.startsWith('relate:'));

  const afterCommit = parseEnvelope(
    db.execute('MATCH (n) RETURN count(n) AS c', null, { readOnly: true })
  );
  assert.equal(afterCommit.rows[0].c, 2);
});
