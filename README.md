# Meridian — Private Supply-Chain Risk X-Ray, Relate Vector+ACID Swap Prover & AI Agent Gate

**Uncover hidden multi-hop share-alike license traps, mathematically prove permissive drop-in replacements inside a live Relate Vector + ACID sandbox, diff release-to-release risk regressions, and gate AI coding agents before they install toxic packages — 100% air-gapped & local via Relate by Neo4j (`@relate/relate` native C-ABI `.rl` + `@relate/relate-wasm`).**

> Built for the **Relate by Neo4j Hackathon 2026 ("Context, Connected")** · GitHub topic: `relate`  
> **Zero API keys required anywhere.** Every feature — browser studio, 3 committed native `.rl` databases, 8-tool `--zero-leak` stdio MCP server, native CLI (`ingest`, `scan`, `gate`, `swap --apply`, `diff`, `query-rl`, `verify-receipt`), 250K-node / 500K-edge scaling suite, 10,000-op endurance soak, and `npm run verify:judge` — runs **100% locally with 0 outbound network calls**.

![Meridian Welcome Screen](docs/screenshot-start.png)

---

## 5-Minute Judge Quickstart (Zero API Keys)

**Prerequisites:** Node.js `>= 20` and `npm`. No Docker, no external database, and no API keys required.

```bash
# 1. Clone and install
npm install

# 2. Run the 1-command fresh-checkout Judge Verification Suite (~18s, 0 API keys, 0 network calls)
#    Runs: tsc --noEmit -> npm test (49 tests) -> vite build -> read-only native .rl check on all 3 data/*.rl stores ->
#          live child-process stdio MCP 8-tool round-trip (--zero-leak + disk outputPath) ->
#          CLI ingest/swap --apply/verify-receipt round-trip -> benchmark artifact verification
npm run verify:judge

# 3. Launch the air-gapped Browser Studio on http://localhost:3000
npm run dev
```

### Point Meridian at Your Own Lockfile in 1 Command

Compile any local `package-lock.json`, `package.json`, `yarn.lock`, `pnpm-lock.yaml`, `requirements.txt`, or `Cargo.lock` into an indexed, durable single-file native `.rl` Relate database (complete with `:SafeAlternative` `VECTOR INDEX` and an initial SHA-256 `:AuditSnapshot`):

```bash
npm run -s cli -- ingest ./package-lock.json --out ./my_app.rl
```

### Official `relate` Binary Verification (No Node Required)

Inspect our committed native `.rl` stores directly using Neo4j's official `relate` binary:

```bash
# 1. Cypher 25 SHORTEST 1: trace both buried strict traps (4-hop GPL & 5-hop AGPL) in the 501-package enterprise store
relate -d data/enterprise_supply_chain.rl --read-only \
  "MATCH p = SHORTEST 1 (r:YourApp)-[:DEPENDS_ON*1..6]->(n:Library) WHERE n.licenseRisk = 'strict' RETURN n.baseName AS lib, n.license AS license, length(p) AS hops ORDER BY hops"

# 2. Query Meridian's real 147-package installed node_modules graph (.rl)
relate -d data/meridian_real_lockfile.rl --read-only \
  "MATCH (l:Library) RETURN l.licenseRisk AS risk, count(l) AS packages ORDER BY packages DESC"

# 3. Inspect persisted SHA-256 AuditSnapshots & Vector-indexed MIT/Apache alternatives in northstar_storefront.rl
relate -d data/northstar_storefront.rl --read-only \
  "MATCH (s:AuditSnapshot) RETURN s.receiptId, s.strictLicenseCount, s.manifestSha256"
```

*(Don't have the `relate` binary on `PATH`? Run the exact same queries through `@relate/relate` C-ABI via `npm run -s cli -- query-rl --db data/enterprise_supply_chain.rl "<CYPHER>"`.)*

---

## Use case

Modern software depends on hundreds of nested dependencies stacked layers deep, and AI coding agents now install new packages autonomously in seconds. A single strict share-alike license (`GPL-3.0`, `AGPL-3.0`) buried 4–5 hops inside an `MIT` wrapper, a newly merged PR regression, a duplicate version clash, or a hidden circular dependency loop can derail an enterprise launch, SOC 2 audit, or acquisition due diligence. Yet engineering and legal teams **cannot legally upload proprietary lockfiles** to third-party cloud scanners.

**Meridian** solves this end-to-end with **zero internet, zero cloud APIs, and zero uploads**:
1. **Zero-Upload Browser Studio (`@relate/relate-wasm`)**: Drop any lockfile to trace multi-hop risk chains in plain English, locate the cleanest intermediate cut-point, click **Prove Safe Swap** (`VECTOR INDEX` + `vector.similarity.cosine()` + live ACID counterfactual rewrite) and **Apply Safe Swap & Export** to download a ready-to-use swapped manifest, run **Release Diff** between v1 and v2 manifests, test the **AI Agent Pre-Install Gate**, and seal executive Markdown reports with a **tamper-evident SHA-256 Compliance Proof Receipt**.
2. **Native `.rl` CLI & 8-Tool `--zero-leak` Stdio MCP Server (`@relate/relate` C-ABI)**: Query committed single-file `.rl` stores in sub-milliseconds, compile any repo's lockfile into `.rl` in 1 command, persist durable `:AuditSnapshot` history (`--persist ./meridian-audit.rl`), verify SHA-256 receipts offline, apply proven swaps directly to disk, and connect Claude Code, Cursor, or Windsurf safely — even with **`--zero-leak` redaction** and **direct-to-disk `outputPath`** so raw proprietary lockfiles never enter a cloud LLM's context.

---

## How it uses Relate

Meridian runs **both** Relate by Neo4j runtimes — **native `@relate/relate` C-ABI** for persistent single-file `.rl` stores, CLI, MCP, and 250K-node / 10K-op soak benchmarks, plus **`@relate/relate-wasm`** inside the air-gapped browser studio — uniting **Graph + Vector + ACID + Query Planner** inside one embedded engine:

| Feature | Relate by Neo4j Capability | Live Cypher 25 Pattern |
| :--- | :--- | :--- |
| **Buried License Traps (1–6 Hops)** | **Cypher 25 `SHORTEST 1` directed traversal** | `MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(risky:Library) WHERE risky.licenseRisk IN ['strict', 'review'] RETURN risky, p, length(p) AS depth` |
| **High-Throughput Graph Ingest** | **Parameterized `UNWIND $rows` batching + native indexes** | `CREATE INDEX FOR (l:Library) ON (l.id)` + `UNWIND $rows AS row CREATE (l:Library {id: row.id, ...})` (**up to 20,774 nodes/sec**) |
| **Compliant Auto-Swap Prover** | **Native `CREATE VECTOR INDEX` + `vector.similarity.cosine()` + ACID counterfactual rewrite** | `CREATE VECTOR INDEX safe_alt_vec FOR (a:SafeAlternative) ON (a.vec)` → cosine ranking → `begin()` → rewire parents & prune risky subtree → re-audit (`1 → 0` strict) → `rollback()` |
| **AI Agent Pre-Install Gate** | **Live ACID speculative sandbox + zero-leak rollback proof** | `begin()` → `CREATE` candidate + hidden transitive chain → `SHORTEST 1` audit → `rollback()` (asserts `nodesAfter === nodesBefore`, **0 leaked nodes across 1,500 consecutive soak rollbacks**) |
| **Release-to-Release Time-Travel Diff** | **Dual isolated Relate graphs + `SHORTEST 1` culprit tracing** | Audits baseline v1 & PR v2 in isolated Relate graphs to pinpoint newly introduced strict/review traps, culprit direct dependencies, and new circular loops |
| **Cleanest Cut-Point & Blast Radius** | **Multi-hop upstream reachability & in-degree scoring** | `MATCH (upstream)-[:DEPENDS_ON*1..5]->(target:Library) WITH target, count(DISTINCT upstream) AS impactedCount WHERE impactedCount >= 2` |
| **Durable Audit History (`.rl`)** | **Native single-file `.rl` ACID `commit()` + `db.checkpoint()`** | Persists `:AuditSnapshot` & `:RiskFinding` nodes across CLI/MCP runs with zero external server |
| **Query Planner Verification** | **Native `conn.classify()` / `db.classify()` logical plans** | Surfaces live `NodeByLabelScan` → `NodeIndexSeek` operator trees directly in Lab, CLI, and scale benchmarks |

---

## Where the data lives

All databases, real-world harvests, and reproducible benchmark reports are committed directly in this repository and regenerated cleanly from scratch with zero internet access (`npm run build:store`):

| Committed Artifact | Size | Contents & Provenance |
| :--- | ---: | :--- |
| [`data/northstar_storefront.rl`](data/northstar_storefront.rl) | 80 KB | Native `@relate/relate` store: Northstar Storefront (13 libraries, 19 edges, 4-hop `GPL-3.0-only` trap, 3-node cycle, 36 `:SafeAlternative` vector nodes, `:AuditSnapshot` `MRD-5B635602F728`, 9 `:RiskFinding` nodes). |
| [`data/meridian_real_lockfile.rl`](data/meridian_real_lockfile.rl) | 188 KB | Native `@relate/relate` store built from this workspace's **real installed `node_modules`** (`data/meridian_real_lockfile.json`): **147 real open-source packages**, 230 dependency edges, 0 strict traps, 6 review licenses. |
| [`data/enterprise_supply_chain.rl`](data/enterprise_supply_chain.rl) | 436 KB | Native `@relate/relate` store: **501-package enterprise monorepo** (514 edges, 2 buried strict traps at 4-hop GPL & 5-hop AGPL, 1 circular loop, 36 `:SafeAlternative` vector nodes). |
| [`data/northstar_storefront.cypher`](data/northstar_storefront.cypher) | 5.6 KB | Human-readable Cypher export of the Northstar Storefront graph. |
| [`bench/SCALE_RESULTS.md`](bench/SCALE_RESULTS.md) | 2.4 KB | Reproducible **1,000 → 250,000 node / 500,005 edge** native Relate scaling & `conn.classify()` planner report (`npm run bench:scale`). |
| [`bench/ENDURANCE_RESULTS.md`](bench/ENDURANCE_RESULTS.md) | 1.3 KB | Reproducible **10,000-op nonstop endurance soak** (50K nodes / 100K edges, 1,500 ACID rollbacks, 0 leaks, `+4.2 MB` RSS) (`npm run bench:endurance`). |
| [`bench/BENCHMARK_RESULTS.md`](bench/BENCHMARK_RESULTS.md) | 0.8 KB | Reproducible **36-project** flat-vs-Relate accuracy & latency report (`npm run benchmark`). |

---

## Benchmarks & Real Relate Engine Findings

### 1. Hyperscale Native Relate Scaling: 1,000 → 250,000 Nodes / 500,005 Edges (`npm run bench:scale`)

Measured directly on native `@relate/relate` C-ABI (100% local, 0 network calls — [`bench/SCALE_RESULTS.md`](bench/SCALE_RESULTS.md)):

| Nodes | Edges | Build + Index | `UNWIND $rows` Rate | Unindexed (`conn.classify()`) | Indexed (`conn.classify()`) | Speedup | Cypher 25 `SHORTEST 1` (5-hop) | ACID Rollback Gate | Zero-Leak |
| ---: | ---: | ---: | ---: | :--- | :--- | ---: | ---: | ---: | :---: |
| 1,000 | 2,005 | 208.4 ms | 12,096/s | 0.365 ms (`NodeByLabelScan`) | 0.291 ms (`NodeIndexSeek`) | **1.3x** | 0.595 ms | 2.019 ms | PASS (0) |
| 10,000 | 20,005 | 1,731.1 ms | **20,774/s** | 0.189 ms (`NodeByLabelScan`) | 0.181 ms (`NodeIndexSeek`) | 1.0x | **0.449 ms** | 1.512 ms | PASS (0) |
| 50,000 | 100,005 | 9,509.7 ms | 19,984/s | 0.708 ms (`NodeByLabelScan`) | 0.156 ms (`NodeIndexSeek`) | **4.5x** | 0.878 ms | 1.654 ms | PASS (0) |
| 100,000 | 200,005 | 20,041.5 ms | 20,411/s | 0.634 ms (`NodeByLabelScan`) | 0.185 ms (`NodeIndexSeek`) | **3.4x** | **0.458 ms** | **1.421 ms** | PASS (0) |
| **250,000** | **500,005** | 57,139.9 ms | 18,603/s | 0.593 ms (`NodeByLabelScan`) | **0.153 ms (`NodeIndexSeek`)** | **3.9x** | **2.748 ms** | **2.028 ms** | **PASS (0)** |

### 2. 10,000-Op Nonstop Endurance Soak Test (`npm run bench:endurance`)

Executed continuously on a **50,000-node / 100,005-edge** native Relate graph with an active `:SafeAlternative` **`VECTOR INDEX`** (**10,000 mixed operations in 5.28 seconds = 1,894 ops/sec**, RSS `+4.2 MB` — [`bench/ENDURANCE_RESULTS.md`](bench/ENDURANCE_RESULTS.md)):

| Nonstop Workload Mix (10,000 Continuous Ops) | Count | p50 Latency | p95 Latency | p99 Latency | Integrity |
| :--- | ---: | ---: | ---: | ---: | :---: |
| Indexed `NodeIndexSeek` Point Lookup | 4,000 | **0.168 ms** | 0.363 ms | 0.663 ms | 100% PASS |
| Cypher 25 `SHORTEST 1` (5-hop AGPL proof) | 3,000 | **0.286 ms** | 0.546 ms | 1.012 ms | 100% PASS |
| Native `vector.similarity.cosine()` Swap Rank | 1,500 | **0.589 ms** | 1.016 ms | 1.760 ms | 100% PASS |
| Live ACID Pre-Install Gate (`begin` → `rollback`) | 1,500 | **1.523 ms** | 2.291 ms | 3.880 ms | **1,500/1,500 blocked · 0 leaks** |

### 3. 36-Project Compliance Accuracy Benchmark (`npm run benchmark`)

- **Benchmark Suite SHA-256:** `2ec6731befc5e9abac998fbea50eb79335b5748315d7082c61af086f02a01570`
- **Coverage:** 25 production-architecture manifests (Next.js, Express, FastAPI, Django, Flask, Actix, Electron, FinTech, Healthcare, Video, BI, ERP, Legal, AI CLI, pnpm, Rust) + 10 adversarial edge cases + **Case #36: Meridian's real 147-package installed `node_modules` lockfile** ([`bench/BENCHMARK_RESULTS.md`](bench/BENCHMARK_RESULTS.md)).

| Metric | Flat Direct Check / Naive Grep | Meridian (Relate Cypher 25 + Vector + ACID) |
| :--- | :---: | :---: |
| **Hidden Deep Transitive License Traps (3–5 Hops)** | **0 / 20 (0%)** | **20 / 20 (100%)** |
| **Exact Strict License Audit Match (36 Projects)** | 12 / 36 (33%) | **36 / 36 (100%)** |
| **Dual-License False Positives (`MIT OR GPL-3.0`)** | 4 false alarms | **0 false alarms** |
| **Circular Dependency Loops Detected** | **0 / 5 (0%)** | **5 / 5 (100%)** |
| **Cleanest Cut-Point Accuracy** | N/A | **19 / 19 (100%)** |
| **Relate Vector Index + ACID Proven Swaps** | N/A | **9 / 9 (100%)** |
| **Tamper-Evident SHA-256 Receipts Issued** | N/A | **36 / 36 (100%)** |
| **Average End-to-End Audit Latency (36 Projects)** | — | **76.7 ms / project** |

---

## 30-Second Visual Walkthrough (`http://localhost:3000`)

1. **Project Map — Prove & Apply Safe Swap**: Click **Start** → **Try Sample Storefront** → click **Strict license found: legacy-pdf-core 0.9.4 (GPL-3.0-only)** to animate the 4-hop `SHORTEST 1` chain. Click **Prove Safe Swap** (`VECTOR INDEX` + `vector.similarity.cosine()` + ACID rollback rewrite, `1 → 0` strict), then click **Apply Safe Swap & Export** to download a ready-to-use lockfile with `pdfkit` (`MIT`) wired cleanly in place.

![Meridian Project Map showing 4-hop GPL-3.0 chain, Cut-Point, and Prove/Apply Safe Swap](docs/screenshot-map.png)

2. **Lab — AI Agent Pre-Install Gate, Release Diff & Cypher 25 Plans**:
   - In **AI Agent Gate**, click **MIT wrapper hiding AGPL core** → live Relate ACID rollback returns **`BLOCK`** (`14 → 14` nodes verified).
   - Switch to **Release Diff** → click **Compare Clean v1.0 vs. Agent PR v1.1** → isolated Relate graphs pinpoint **`REGRESSION`**, culprit direct dependency **`checkout-kit 3.2.1`**, newly buried **`legacy-pdf-core 0.9.4 (GPL-3.0-only)`**, and the new circular loop.
   - Switch to **Cypher 25 & Query Plans** → inspect live `db.classify()` logical plan trees directly on the active graph.

![Meridian AI Agent Pre-Install Gate and 8-Tool MCP Server Setup](docs/screenshot-agent-gate.png)

![Meridian Release-to-Release Time-Travel Dependency Diff](docs/screenshot-release-diff.png)

3. **Plain-English Report & SHA-256 Compliance Receipt**: Open **Report** to view your tamper-evident **SHA-256 Compliance Proof Receipt** (`MRD-...`), ask local plain-English questions, and download executive Markdown reports.

![Meridian Plain-English Health Report with Tamper-Evident SHA-256 Compliance Receipt](docs/screenshot-report.png)

---

## 8-Tool `--zero-leak` Stdio MCP Server & Native CLI

Meridian's MCP server (`mcp/meridian-mcp.ts`) communicates strictly over **local OS `stdio` pipes** (no HTTP server, no open ports, 0 outbound calls). Even when connected to a cloud-backed coding agent (Claude Code, Cursor, Windsurf), enabling **`--zero-leak`** and passing **`outputPath`** redacts proprietary project names and `@scope/*` internal packages and writes swapped/cleaned lockfiles directly to local disk — returning **0 raw manifest bytes** into the agent's context.

### MCP Configuration (Claude Code, Cursor, Windsurf, or Local Ollama MCP Client)

```json
{
  "mcpServers": {
    "meridian-relate": {
      "command": "npx",
      "args": [
        "tsx", "mcp/meridian-mcp.ts",
        "--persist", "./meridian-audit.rl",
        "--zero-leak"
      ]
    }
  }
}
```

### All 8 Local Relate MCP Tools

| # | Tool Name | What It Executes Inside Embedded Relate |
| :---: | :--- | :--- |
| 1 | `scan_project_manifest` | Cypher 25 `SHORTEST 1` audit, cut-points, SHA-256 receipt, optional `.rl` `:AuditSnapshot` commit, and `--zero-leak` private-name redaction. |
| 2 | `pre_install_license_gate` | Opens `begin()`, inserts candidate + transitive deps, runs `SHORTEST 1` trap detection, executes `rollback()`, returns `ALLOW`/`REVIEW`/`BLOCK` + zero-leak proof. |
| 3 | `prove_compliant_swap` | Runs `CREATE VECTOR INDEX` + `vector.similarity.cosine()` + ACID counterfactual graph rewrite proving `strictBefore → strictAfter`. |
| 4 | `simulate_cut_point` | Tests `DETACH DELETE` of a recommended cut-point inside an ACID rollback transaction and measures risks cleared + disconnected libraries. |
| 5 | `export_clean_manifest` | Generates a format-preserving clean or auto-swapped manifest; with `outputPath` or `--zero-leak`, writes directly to disk with **0 raw manifest bytes returned in JSON**. |
| 6 | `diff_manifest_releases` | Compares baseline v1 vs. candidate PR v2 in isolated Relate graphs to surface new strict/review traps, culprit direct dependencies, and new loops. |
| 7 | `verify_compliance_receipt` | Cryptographically verifies any `ComplianceAuditReceipt` SHA-256 manifest + verdict fingerprint offline. |
| 8 | `query_relate_cypher` | Runs strict read-only Cypher 25 against either any native `.rl` file (`dbPath`) or the active manifest graph. |

### Native CLI Reference (`npm run -s cli -- ...`)

CI exit codes: **`0`** = clean/allowed/verified, **`1`** = review/usage error, **`2`** = strict share-alike trap / regression / tamper detected.

```bash
# Compile any lockfile into a durable indexed native .rl database in 1 command
npm run -s cli -- ingest ./package-lock.json --out ./my_app.rl

# Audit any lockfile locally + persist AuditSnapshot into a native .rl store
npm run -s cli -- scan sample-test-project-lock.json --persist ./meridian-audit.rl

# Query any native .rl store directly with Cypher 25 + conn.classify() plan operators
npm run -s cli -- query-rl --db data/northstar_storefront.rl "MATCH (s:AuditSnapshot) RETURN s.receiptId, s.strictLicenseCount"

# Gate a candidate install inside a live Relate ACID rollback transaction
npm run -s cli -- gate sample-test-project-lock.json fast-pdf GPL-3.0-only

# Prove a permissive drop-in swap AND apply it directly to a ready-to-use lockfile
npm run -s cli -- swap sample-test-project-lock.json document-layout --apply ./northstar-swapped-lock.json

# Release-to-Release Time-Travel Dependency Diff (CI PR gate)
npm run -s cli -- diff v1-lock.json v2-pr-lock.json

# Cryptographically verify a saved SHA-256 Compliance Proof Receipt offline
npm run -s cli -- verify-receipt sample-test-project-lock.json receipt.json
```

---

## Honest Limits & Engineering Tradeoffs

We document real measured boundaries transparently rather than hiding edge cases:

1. **Offline SPDX Catalog vs. Live Registry Lookup:** Because Meridian guarantees **0 outbound network calls**, manifests that omit inline license fields (such as raw `requirements.txt` or `yarn.lock` files without `license:` metadata) rely on Meridian's embedded offline SPDX catalog. Unlisted private or niche packages are classified conservatively as `unknown` rather than silently assumed safe.
2. **Browser Canvas Cap vs. Untrimmed Native CLI/MCP:** To keep 60fps interactive force-directed rendering responsive on laptops, the browser visual map caps rendered canvas nodes at 140 (while prioritizing every risky path and cut-point). The native `@relate/relate` CLI, MCP server, and `.rl` ingest pipeline run untrimmed (tested up to **250,000 nodes / 500,005 edges**).
3. **Cloud-Agent MCP Context Boundary:** Meridian's stdio MCP server never makes network calls, but when attached to a cloud coding agent (e.g., Claude Code or Cursor), tool responses enter the agent's context window. Enabling `--zero-leak` and supplying `outputPath` on `export_clean_manifest` redacts proprietary project names / `@scope/*` internal packages and keeps raw lockfile bytes strictly on local disk. For strict air-gap workflows, pair Meridian with a local model (Ollama/LM Studio) or use the Browser Studio / CLI directly.
4. **Manifest Swap vs. Source Code Import Rewrite:** `Apply Safe Swap & Export` (`cli swap --apply`) cleanly rewires lockfile/manifest entries and prunes risky subtrees, verified to re-scan with 0 strict licenses. Developers still update the corresponding application `import` statements where the replacement package's API differs.
5. **Relate `.rl` Exclusive Writer Locks:** Native `@relate/relate` enforces one writer per `.rl` file while allowing unlimited concurrent `readOnly: true` readers. Meridian opens `query-rl` and read-only MCP queries with `{ readOnly: true }`, and explicitly checkpoints (`db.checkpoint()`) and releases handles immediately after every write.

---

## Air-Gapped Security & Privacy Guarantees

- **100% Air-Gapped / 0 External Network Requests:** All fonts are locally bundled via `@fontsource`, and all Relate WASM + native binaries execute locally. Verified in headless Chromium with `context.setOffline(true)` and **0 outbound network calls**.
- **Browser-Enforced Zero-Exfiltration CSP:** Express enforces `Content-Security-Policy` with `connect-src 'self' blob: data:` and `form-action 'none'`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`.
- **Untrusted Input Hardening:** Read-only agent Cypher guard (`readOnly: true`), Cypher comment-breakout neutralization, allowlisted node labels, prototype-pollution key stripping, 15 MB size cap, path-traversal filename sanitization, and one-click `localStorage` wipe.

---

## Mandatory Disclosures (Official Rules)

- **AI Coding Assistance:** AI coding assistants were used during development for scaffolding, refactoring, test generation, and documentation drafting. All architecture decisions, Cypher 25 queries, Relate native/WASM integration, benchmarks, security hardening, and verification suites were directed, reviewed, and verified during the hackathon period.
- **Starter Template Origin:** Initialized from Google's AI Studio React + Vite + Express starter template. All Relate by Neo4j integration (`@relate/relate` + `@relate/relate-wasm`), committed `.rl` stores, multi-format lockfile parsers, Cypher 25 `SHORTEST 1` risk engine, native `VECTOR INDEX` + ACID swap prover, Release Diff, SHA-256 receipts, CLI, 8-tool `--zero-leak` MCP server, interactive graph studio, 60-second animated guide, and benchmarks were built specifically for this hackathon.
- **Zero External LLM / API Dependency:** Meridian requires **zero external API keys** and makes **zero LLM or network API calls** across every feature, benchmark, and judge verification step.
- **Real Data Attribution:** `data/meridian_real_lockfile.rl` and `data/meridian_real_lockfile.json` were harvested locally from the open-source packages installed in this project's `node_modules` directory (each retaining its declared SPDX license).

---

## License

MIT — see [`LICENSE`](LICENSE).
