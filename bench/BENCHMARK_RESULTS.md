# Meridian 36-Project Compliance Benchmark Results

Reproducible command: `npm run benchmark` · Generated on `2026-12-11` · 0 external network calls.

| Metric | Flat Direct Check / Naive Grep | Meridian (Relate Cypher 25 + Vector + ACID) |
| :--- | :---: | :---: |
| Deep Transitive Traps (3–5 Hops) | 0/20 (0%) | **20/20 (100%)** |
| Exact Strict License Audit Match | 12/36 (33%) | **36/36 (100%)** |
| Dual-License False Positives (`MIT OR GPL`) | 4 false alarms | **0 false alarms** |
| Circular Dependency Loops Detected | 0/5 (0%) | **5/5 (100%)** |
| Cleanest Cut-Point Accuracy | N/A | **19/19 (100%)** |
| Relate Vector + ACID Proven Swaps | N/A | **9/9 (100%)** |
| Tamper-Evident SHA-256 Receipts Issued | N/A | **36/36 (100%)** |
| Average End-to-End Audit Latency | — | **76.7 ms** |
