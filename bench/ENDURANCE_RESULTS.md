# Meridian Nonstop Native Relate Endurance Soak Test (`@relate/relate`)

Reproducible command: `npm run bench:endurance` · Generated on `2026-12-11` · Engine: native `@relate/relate` C-ABI (0 network calls).

- **Graph Size:** 50,000 dependency nodes, 100,005 `:DEPENDS_ON` edges, 36 `:SafeAlternative` vector nodes (native `VECTOR INDEX` active).
- **Total Nonstop Workload:** **10,000 mixed queries** in **5.28s** (**1,894 ops/sec**).
- **ACID Rollback Zero-Leak Guarantee:** **1,500 / 1,500** speculative toxic installs caught and rolled back with **0 leaked nodes** and **0 leaked edges** (`50,036 -> 50,036`).
- **Memory Stability:** RSS `382.2 MB -> 386.4 MB` (**+4.2 MB** delta across 10,000 nonstop operations).

| Workload Mix (10,000 Nonstop Ops) | Count | p50 Latency | p95 Latency | p99 Latency | Integrity |
| :--- | ---: | ---: | ---: | ---: | :---: |
| Indexed `NodeIndexSeek` Point Lookup | 4,000 | **0.168 ms** | 0.363 ms | 0.663 ms | 100% PASS |
| Cypher 25 `SHORTEST 1` (5-hop AGPL proof) | 3,000 | **0.286 ms** | 0.546 ms | 1.012 ms | 100% PASS |
| Native `vector.similarity.cosine()` Swap Rank | 1,500 | **0.589 ms** | 1.016 ms | 1.76 ms | 100% PASS |
| Live ACID Pre-Install Gate (`begin` -> `rollback`) | 1,500 | **1.523 ms** | 2.291 ms | 3.88 ms | **0 leaks** |
