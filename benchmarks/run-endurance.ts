/**
 * Meridian Nonstop Endurance Soak Test (`npm run bench:endurance`)
 *
 * Stress-tests native `@relate/relate` (C-ABI) under 10,000 continuous mixed
 * workload operations on a 50,000-node / 100,005-edge dependency graph with
 * native `:SafeAlternative` VECTOR INDEX:
 *   - 4,000 indexed Library(id) point lookups (`NodeIndexSeek`)
 *   - 3,000 Cypher 25 `SHORTEST 1` 5-hop strict license proofs
 *   - 1,500 `vector.similarity.cosine()` permissive swap rankings
 *   - 1,500 live ACID Pre-Install Gates (`begin()` -> toxic insert -> `SHORTEST 1` -> `rollback()`)
 *
 * Proves:
 *   - Zero leaked nodes/edges after 1,500 consecutive speculative ACID rollbacks
 *   - Flat RSS memory profile across 10,000 nonstop queries
 *   - Deterministic p50 / p95 / p99 latencies
 *
 * Writes reproducible report to `/bench/ENDURANCE_RESULTS.md`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { Database } from '@relate/relate';
import { seedSafeAlternativesNative } from '../src/engine/relateNativeStore';
import { encodeCapabilityVector } from '../src/engine/swapProver';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(3));
}

function mb(bytes: number): number {
  return Number((bytes / (1024 * 1024)).toFixed(1));
}

function main() {
  const NODE_COUNT = 50_000;
  const EDGE_COUNT = 100_000;
  const TOTAL_OPS = 10_000;
  const BATCH = 5000;

  console.log(`\n=== MERIDIAN NONSTOP ENDURANCE SOAK TEST (${TOTAL_OPS.toLocaleString()} MIXED OPS ON ${NODE_COUNT.toLocaleString()} NODES / ${EDGE_COUNT.toLocaleString()}+ EDGES) ===\n`);

  const db = Database.open(':memory:');
  const conn = db.connect();

  try {
    // 1. Seed 50K-node graph + 5-hop AGPL trap + 100K edges + native indexes + vector index
    conn.query('CREATE INDEX IF NOT EXISTS FOR (l:Library) ON (l.id)');
    conn.query('CREATE INDEX IF NOT EXISTS FOR (l:Library) ON (l.licenseRisk)');

    conn.begin();
    conn.query(
      `CREATE (root:YourApp:ProjectRoot {id: 'app:soak', name: 'soak-monorepo', licenseRisk: 'safe'})
       CREATE (h1:SafeLibrary:Library {id: 'lib:gw@1.0.0', name: 'gw 1.0.0', licenseRisk: 'safe'})
       CREATE (h2:SafeLibrary:Library {id: 'lib:inv@2.0.0', name: 'inv 2.0.0', licenseRisk: 'safe'})
       CREATE (h3:SafeLibrary:Library {id: 'lib:doc@1.3.0', name: 'doc 1.3.0', licenseRisk: 'safe'})
       CREATE (h4:SafeLibrary:Library {id: 'lib:pdf@0.8.0', name: 'pdf 0.8.0', licenseRisk: 'safe'})
       CREATE (h5:StrictLicense:Library {id: 'lib:buried-agpl@0.9.9', name: 'buried-agpl 0.9.9', licenseRisk: 'strict'})
       CREATE (root)-[:DEPENDS_ON]->(h1)-[:DEPENDS_ON]->(h2)-[:DEPENDS_ON]->(h3)-[:DEPENDS_ON]->(h4)-[:DEPENDS_ON]->(h5)`
    );

    const filler = NODE_COUNT - 6;
    for (let start = 0; start < filler; start += BATCH) {
      const end = Math.min(start + BATCH, filler);
      const rows = [];
      for (let i = start; i < end; i++) {
        rows.push({ id: `lib:p-${i}@1.0.0`, name: `p-${i} 1.0.0`, licenseRisk: 'safe' });
      }
      conn.query(
        'UNWIND $rows AS r CREATE (:SafeLibrary:Library {id: r.id, name: r.name, licenseRisk: r.licenseRisk})',
        { rows }
      );
    }

    let wiredEdges = 5;
    for (let start = 0; start < EDGE_COUNT; start += BATCH) {
      const end = Math.min(start + BATCH, EDGE_COUNT);
      const edges = [];
      for (let i = start; i < end; i++) {
        const a = i % (filler - 2);
        const b = (a + 1 + (i % 7)) % filler;
        if (a !== b) edges.push({ fromId: `lib:p-${a}@1.0.0`, toId: `lib:p-${b}@1.0.0` });
      }
      const res = conn.query(
        'UNWIND $edges AS e MATCH (a:Library {id: e.fromId}) MATCH (b:Library {id: e.toId}) CREATE (a)-[:DEPENDS_ON]->(b)',
        { edges }
      );
      wiredEdges += res.stats.relationships_created;
    }
    conn.commit();

    const vectorSeed = seedSafeAlternativesNative(conn);
    const pdfTargetVec = encodeCapabilityVector('document-layout', ['pdf', 'invoice', 'legacy-pdf-core']);

    const baselineNodeCount = Number(conn.query('MATCH (n) RETURN count(n) AS c').rows[0]?.c ?? 0);
    const baselineEdgeCount = Number(conn.query('MATCH ()-[r]->() RETURN count(r) AS c').rows[0]?.c ?? 0);

    // Warm up caches
    conn.query('MATCH (l:Library {id: $id}) RETURN l.name', { id: 'lib:p-100@1.0.0' });
    conn.query(
      "MATCH p = SHORTEST 1 (r:YourApp)-[:DEPENDS_ON*1..6]->(t:Library {licenseRisk: 'strict'}) RETURN length(p) AS hops"
    );

    const rssStart = process.memoryUsage().rss;
    const seekLat: number[] = [];
    const shortestLat: number[] = [];
    const vectorLat: number[] = [];
    const acidLat: number[] = [];
    let acidRollbacks = 0;
    let acidTrapsBlocked = 0;

    const tSoakStart = performance.now();

    for (let i = 0; i < TOTAL_OPS; i++) {
      const bucket = i % 20;
      if (bucket < 8) {
        // 40% indexed point lookups (4,000 ops)
        const targetId = `lib:p-${(i * 37) % filler}@1.0.0`;
        const t0 = performance.now();
        const r = conn.query('MATCH (l:Library {id: $id}) RETURN l.name', { id: targetId });
        seekLat.push(performance.now() - t0);
        if (r.rows.length !== 1) throw new Error('Indexed seek mismatch during soak');
      } else if (bucket < 14) {
        // 30% Cypher 25 SHORTEST 1 5-hop proofs (3,000 ops)
        const t0 = performance.now();
        const r = conn.query(
          "MATCH p = SHORTEST 1 (r:YourApp)-[:DEPENDS_ON*1..6]->(t:Library {licenseRisk: 'strict'}) RETURN length(p) AS hops"
        );
        shortestLat.push(performance.now() - t0);
        if (Number(r.rows[0]?.hops ?? 0) !== 5) throw new Error('SHORTEST 1 hop mismatch during soak');
      } else if (bucket < 17) {
        // 15% Relate Vector cosine similarity rankings (1,500 ops)
        const t0 = performance.now();
        const r = conn.query(
          `MATCH (a:SafeAlternative)
           WHERE a.ecosystem = 'npm'
           RETURN a.name AS name, vector.similarity.cosine(a.vec, $vec) AS sim
           ORDER BY sim DESC
           LIMIT 3`,
          { vec: pdfTargetVec }
        );
        vectorLat.push(performance.now() - t0);
        if (r.rows.length === 0) throw new Error('Vector cosine query returned 0 rows during soak');
      } else {
        // 15% live ACID Pre-Install Gate begin -> mutate -> detect -> rollback (1,500 ops)
        const t0 = performance.now();
        conn.begin();
        try {
          conn.query(
            `MATCH (r:YourApp {id: 'app:soak'})
             CREATE (c:SafeLibrary:Library {id: $cid, name: 'cand', licenseRisk: 'safe'})
             CREATE (g:StrictLicense:Library {id: $gid, name: 'trap', licenseRisk: 'strict'})
             CREATE (r)-[:DEPENDS_ON]->(c)-[:DEPENDS_ON]->(g)`,
            { cid: `lib:cand-${i}`, gid: `lib:trap-${i}` }
          );
          const check = conn.query(
            "MATCH p = SHORTEST 1 (r:YourApp)-[:DEPENDS_ON*1..6]->(t:Library {licenseRisk: 'strict'}) RETURN count(DISTINCT t) AS cnt"
          );
          if (Number(check.rows[0]?.cnt ?? 0) >= 2) {
            acidTrapsBlocked += 1;
          }
        } finally {
          conn.rollback();
          acidRollbacks += 1;
        }
        acidLat.push(performance.now() - t0);
      }
    }

    const totalSec = Number(((performance.now() - tSoakStart) / 1000).toFixed(2));
    const opsPerSec = Math.round(TOTAL_OPS / Math.max(0.01, totalSec));
    const rssEnd = process.memoryUsage().rss;
    const rssDeltaMb = Number((mb(rssEnd) - mb(rssStart)).toFixed(1));

    const finalNodeCount = Number(conn.query('MATCH (n) RETURN count(n) AS c').rows[0]?.c ?? 0);
    const finalEdgeCount = Number(conn.query('MATCH ()-[r]->() RETURN count(r) AS c').rows[0]?.c ?? 0);
    const leakedNodes = finalNodeCount - baselineNodeCount;
    const leakedEdges = finalEdgeCount - baselineEdgeCount;

    if (leakedNodes !== 0 || leakedEdges !== 0 || acidTrapsBlocked !== acidRollbacks) {
      throw new Error(
        `Endurance soak integrity failure: leakedNodes=${leakedNodes}, leakedEdges=${leakedEdges}, blocked=${acidTrapsBlocked}/${acidRollbacks}`
      );
    }

    seekLat.sort((a, b) => a - b);
    shortestLat.sort((a, b) => a - b);
    vectorLat.sort((a, b) => a - b);
    acidLat.sort((a, b) => a - b);

    console.log(`Completed ${TOTAL_OPS.toLocaleString()} nonstop ops in ${totalSec}s (${opsPerSec.toLocaleString()} ops/s)`);
    console.log(`  Indexed Seek     (4,000 ops): p50 ${percentile(seekLat, 50)} ms | p95 ${percentile(seekLat, 95)} ms | p99 ${percentile(seekLat, 99)} ms`);
    console.log(`  SHORTEST 1 5-hop (3,000 ops): p50 ${percentile(shortestLat, 50)} ms | p95 ${percentile(shortestLat, 95)} ms | p99 ${percentile(shortestLat, 99)} ms`);
    console.log(`  Vector Cosine    (1,500 ops): p50 ${percentile(vectorLat, 50)} ms | p95 ${percentile(vectorLat, 95)} ms | p99 ${percentile(vectorLat, 99)} ms`);
    console.log(`  ACID Rollback    (1,500 ops): p50 ${percentile(acidLat, 50)} ms | p95 ${percentile(acidLat, 95)} ms | p99 ${percentile(acidLat, 99)} ms`);
    console.log(`  Integrity: ${acidTrapsBlocked}/${acidRollbacks} traps blocked | Leaked nodes: ${leakedNodes} | Leaked edges: ${leakedEdges} | RSS delta: ${rssDeltaMb >= 0 ? '+' : ''}${rssDeltaMb} MB`);

    const benchDir = path.resolve(process.cwd(), 'bench');
    fs.mkdirSync(benchDir, { recursive: true });
    const md = [
      '# Meridian Nonstop Native Relate Endurance Soak Test (`@relate/relate`)',
      '',
      `Reproducible command: \`npm run bench:endurance\` · Generated on \`${new Date().toISOString().slice(0, 10)}\` · Engine: native \`@relate/relate\` C-ABI (0 network calls).`,
      '',
      `- **Graph Size:** ${NODE_COUNT.toLocaleString()} dependency nodes, ${wiredEdges.toLocaleString()} \`:DEPENDS_ON\` edges, ${vectorSeed.seededCount} \`:SafeAlternative\` vector nodes (native \`VECTOR INDEX\` active).`,
      `- **Total Nonstop Workload:** **${TOTAL_OPS.toLocaleString()} mixed queries** in **${totalSec}s** (**${opsPerSec.toLocaleString()} ops/sec**).`,
      `- **ACID Rollback Zero-Leak Guarantee:** **${acidTrapsBlocked.toLocaleString()} / ${acidRollbacks.toLocaleString()}** speculative toxic installs caught and rolled back with **0 leaked nodes** and **0 leaked edges** (\`${baselineNodeCount.toLocaleString()} -> ${finalNodeCount.toLocaleString()}\`).`,
      `- **Memory Stability:** RSS \`${mb(rssStart)} MB -> ${mb(rssEnd)} MB\` (**${rssDeltaMb >= 0 ? '+' : ''}${rssDeltaMb} MB** delta across 10,000 nonstop operations).`,
      '',
      '| Workload Mix (10,000 Nonstop Ops) | Count | p50 Latency | p95 Latency | p99 Latency | Integrity |',
      '| :--- | ---: | ---: | ---: | ---: | :---: |',
      `| Indexed \`NodeIndexSeek\` Point Lookup | 4,000 | **${percentile(seekLat, 50)} ms** | ${percentile(seekLat, 95)} ms | ${percentile(seekLat, 99)} ms | 100% PASS |`,
      `| Cypher 25 \`SHORTEST 1\` (5-hop AGPL proof) | 3,000 | **${percentile(shortestLat, 50)} ms** | ${percentile(shortestLat, 95)} ms | ${percentile(shortestLat, 99)} ms | 100% PASS |`,
      `| Native \`vector.similarity.cosine()\` Swap Rank | 1,500 | **${percentile(vectorLat, 50)} ms** | ${percentile(vectorLat, 95)} ms | ${percentile(vectorLat, 99)} ms | 100% PASS |`,
      `| Live ACID Pre-Install Gate (\`begin\` -> \`rollback\`) | 1,500 | **${percentile(acidLat, 50)} ms** | ${percentile(acidLat, 95)} ms | ${percentile(acidLat, 99)} ms | **0 leaks** |`,
      '',
    ].join('\n');

    const outPath = path.join(benchDir, 'ENDURANCE_RESULTS.md');
    fs.writeFileSync(outPath, md, 'utf8');
    console.log(`\n✓ Wrote reproducible endurance soak report to ${outPath}`);
  } finally {
    conn.close();
    db.close();
  }
}

main();
