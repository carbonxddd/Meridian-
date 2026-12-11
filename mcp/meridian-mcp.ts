#!/usr/bin/env tsx
/**
 * Meridian MCP Server (Model Context Protocol — JSON-RPC 2.0 over stdio)
 *
 * Gives AI coding agents (Claude Code, Cursor, Codex, Windsurf, etc.) direct
 * browser-free access to Meridian's embedded Relate by Neo4j graph engine
 * (with optional `--persist <file.rl>` native single-file `.rl` audit history):
 *   1. scan_project_manifest     — Multi-hop Cypher 25 SHORTEST 1 audit + SHA-256 receipt + optional .rl persistence
 *   2. pre_install_license_gate  — Speculative ACID transaction gate (ALLOW / REVIEW / BLOCK) with guaranteed rollback
 *   3. prove_compliant_swap      — Native Relate VECTOR INDEX + vector.similarity.cosine() + ACID counterfactual swap proof
 *   4. simulate_cut_point        — Speculative ACID removal test showing exact risks cleared & disconnected libraries
 *   5. export_clean_manifest     — Generates a format-preserving clean or auto-swapped manifest draft
 *   6. diff_manifest_releases    — Release-to-Release Time-Travel Dependency Diff catching newly introduced license/loop regressions
 *   7. verify_compliance_receipt — Offline cryptographic SHA-256 verification of any Meridian ComplianceAuditReceipt
 *   8. query_relate_cypher       — Runs read-only Cypher 25 against either the loaded manifest OR any native `.rl` database file
 *
 * 100% local, 0 bytes uploaded, zero external API keys required.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluatePreInstallGate,
  simulateCutPointRemoval,
  type CandidateTransitiveDep,
} from '../src/engine/agentGate';
import {
  generateComplianceReceipt,
  verifyComplianceReceipt,
  type ComplianceAuditReceipt,
} from '../src/engine/auditReceipt';
import {
  buildCleanedManifestExport,
  buildSwappedManifestExport,
  planRiskCleanup,
} from '../src/engine/manifestCleaner';
import {
  loadManifestIntoNodeRelate,
  readSafeManifestFile,
  type LoadedNodeRelateContext,
} from '../src/engine/nodeRelateRuntime';
import {
  appendAuditSnapshotToRl,
  ingestGraphBatchNative,
  openNativeRelateStore,
  queryRlDatabase,
} from '../src/engine/relateNativeStore';
import { diffProjectManifests } from '../src/engine/releaseDiff';
import { runProjectRiskAudit } from '../src/engine/riskAudit';
import {
  detectEcosystemFromFormat,
  proveCompliantSwap,
} from '../src/engine/swapProver';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

const PROTOCOL_VERSION = '2024-11-05';

function readCliPersistFlag(): string | null {
  const idx = process.argv.indexOf('--persist');
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  return null;
}

const DEFAULT_PERSIST_DB_PATH = readCliPersistFlag();
const DEFAULT_ZERO_LEAK_MODE = process.argv.includes('--zero-leak');

function isZeroLeakActive(args: Record<string, unknown>): boolean {
  if (typeof args.zeroLeak === 'boolean') return args.zeroLeak;
  return DEFAULT_ZERO_LEAK_MODE;
}

function redactPrivateString(text: string, projectName?: string): string {
  let out = text;
  if (projectName && projectName.trim().length > 1) {
    const escaped = projectName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '[REDACTED-APP]');
  }
  // Redact private scoped npm namespaces like @acme/internal-sdk -> [PRIVATE-PKG-xxxx]
  out = out.replace(/@[a-z0-9._-]+\/[a-z0-9._-]+/gi, (match) => {
    const hash = crypto.createHash('sha256').update(match).digest('hex').slice(0, 6);
    return `[PRIVATE-PKG-${hash}]`;
  });
  return out;
}

function redactPayloadDeep(value: unknown, projectName?: string): unknown {
  if (typeof value === 'string') return redactPrivateString(value, projectName);
  if (Array.isArray(value)) return value.map((item) => redactPayloadDeep(item, projectName));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactPayloadDeep(v, projectName);
    }
    return out;
  }
  return value;
}

function isWithinDirectory(targetPath: string, allowedRoot: string): boolean {
  const rel = path.relative(allowedRoot, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveSafeOutputPath(outputPathArg: string): string {
  const resolved = path.resolve(outputPathArg);
  const cwdReal = fs.realpathSync(process.cwd());
  const tmpReal = fs.realpathSync(os.tmpdir());

  // Walk up to nearest existing ancestor to prevent symlink escapes outside allowed roots
  let probe = resolved;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  const canonicalAncestor = fs.existsSync(probe) ? fs.realpathSync(probe) : probe;
  const relativeRemainder = path.relative(probe, resolved);
  const canonicalTarget = path.resolve(canonicalAncestor, relativeRemainder);

  if (!isWithinDirectory(canonicalTarget, cwdReal) && !isWithinDirectory(canonicalTarget, tmpReal)) {
    throw new Error(
      'Security block: outputPath must stay inside the current workspace or system temp directory.'
    );
  }
  return canonicalTarget;
}

export const MCP_TOOLS = [
  {
    name: 'scan_project_manifest',
    description:
      'Load a local project dependency file (package-lock.json, package.json, yarn.lock, pnpm-lock.yaml, requirements.txt, Cargo.lock) into an embedded Relate by Neo4j graph and run Cypher 25 SHORTEST 1 checks for hidden license traps, cleanest cut-points, duplicate versions, blast-radius hubs, and circular loops. Optionally persists an AuditSnapshot into a native .rl Relate store.',
    inputSchema: {
      type: 'object',
      properties: {
        manifestPath: {
          type: 'string',
          description: 'Local path to a lockfile or manifest (e.g. ./package-lock.json).',
        },
        manifestContent: {
          type: 'string',
          description: 'Optional raw manifest text when calling without a file path.',
        },
        fileName: {
          type: 'string',
          description: 'Optional filename hint when supplying manifestContent (e.g. package-lock.json).',
        },
        persistDbPath: {
          type: 'string',
          description: 'Optional path to a single-file native .rl Relate store where the AuditSnapshot will be durably recorded.',
        },
        zeroLeak: {
          type: 'boolean',
          description: 'When true (or when server starts with --zero-leak), redacts proprietary project names and private @scope packages before returning MCP JSON.',
        },
      },
    },
  },
  {
    name: 'pre_install_license_gate',
    description:
      'Call BEFORE installing any new package. Opens a real Relate ACID transaction (db.begin()), speculatively inserts the candidate package (and optional transitive chain), runs Cypher 25 license/conflict checks, rolls back cleanly (db.rollback()), and returns ALLOW, REVIEW, or BLOCK with the exact hop-by-hop proof path.',
    inputSchema: {
      type: 'object',
      required: ['packageName'],
      properties: {
        manifestPath: {
          type: 'string',
          description: 'Path to the project lockfile to test against.',
        },
        manifestContent: {
          type: 'string',
          description: 'Optional raw manifest text instead of manifestPath.',
        },
        fileName: {
          type: 'string',
          description: 'Filename hint for manifestContent.',
        },
        packageName: {
          type: 'string',
          description: 'Candidate package name the agent wants to install (e.g. pdf-helper or mysqlclient).',
        },
        version: {
          type: 'string',
          description: 'Optional candidate version (defaults to 1.0.0).',
        },
        license: {
          type: 'string',
          description: 'Optional SPDX license string (falls back to Meridian offline SPDX catalog if omitted).',
        },
        parentLibraryName: {
          type: 'string',
          description: 'Optional existing library in the graph that pulls in this candidate.',
        },
        transitiveDeps: {
          type: 'array',
          description: 'Optional transitive libraries pulled in by the candidate.',
          items: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' },
              version: { type: 'string' },
              license: { type: 'string' },
            },
          },
        },
      },
    },
  },
  {
    name: 'prove_compliant_swap',
    description:
      'Use Relate native VECTOR INDEX + Cypher 25 vector.similarity.cosine() to find the best permissive drop-in replacement (MIT/Apache-2.0/BSD) for a risky library or cut-point, then run a live Relate ACID counterfactual graph rewrite (db.begin() -> swap -> re-audit -> db.rollback()) proving strict risks drop while parent links stay intact.',
    inputSchema: {
      type: 'object',
      required: ['targetLibrary'],
      properties: {
        manifestPath: { type: 'string' },
        manifestContent: { type: 'string' },
        fileName: { type: 'string' },
        targetLibrary: {
          type: 'string',
          description: 'Library or cut-point to replace (e.g. document-layout, mysqlclient, pymupdf).',
        },
        riskContextNames: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional related risky package names in the chain to enrich semantic vector matching.',
        },
      },
    },
  },
  {
    name: 'simulate_cut_point',
    description:
      'Simulate removing a library (such as a Relate-recommended cut-point) inside a live Relate ACID transaction, measure exact strict/review license reduction and disconnected downstream packages, and automatically roll back so the graph stays untouched.',
    inputSchema: {
      type: 'object',
      required: ['targetLibrary'],
      properties: {
        manifestPath: { type: 'string' },
        manifestContent: { type: 'string' },
        fileName: { type: 'string' },
        targetLibrary: {
          type: 'string',
          description: 'Library base name or display name to test removing (e.g. document-layout).',
        },
      },
    },
  },
  {
    name: 'export_clean_manifest',
    description:
      'Generate a format-preserving clean manifest draft (e.g. package-lock-clean.json, requirements-clean.txt) with strict/review risks stripped, OR apply a proven replacement swap directly in-place when swapTarget and swapReplacement are supplied.',
    inputSchema: {
      type: 'object',
      properties: {
        manifestPath: { type: 'string' },
        manifestContent: { type: 'string' },
        fileName: { type: 'string' },
        swapTarget: {
          type: 'string',
          description: 'Optional risky package/cut-point baseName to replace in place.',
        },
        swapReplacement: {
          type: 'object',
          description: 'Optional permissive replacement ({ name, version, license }) to inject in place of swapTarget.',
          properties: {
            name: { type: 'string' },
            version: { type: 'string' },
            license: { type: 'string' },
          },
        },
        outputPath: {
          type: 'string',
          description: 'Optional local filesystem path to write the clean/swapped manifest directly to disk without returning raw manifest bytes in MCP JSON (recommended for cloud coding agents).',
        },
        zeroLeak: {
          type: 'boolean',
          description: 'When true, never returns raw manifest content in the MCP JSON payload (writes to outputPath or returns summary metadata only).',
        },
      },
    },
  },
  {
    name: 'diff_manifest_releases',
    description:
      'Release-to-Release Time-Travel Dependency Diff: compare a baseline manifest (v1) against a candidate PR/release manifest (v2) inside isolated Relate graphs using Cypher 25 SHORTEST 1 to pinpoint newly introduced strict/review traps, culprit direct dependencies, and new circular loops.',
    inputSchema: {
      type: 'object',
      properties: {
        beforePath: { type: 'string', description: 'Path to baseline manifest file (v1).' },
        afterPath: { type: 'string', description: 'Path to candidate manifest file (v2).' },
        beforeContent: { type: 'string', description: 'Optional raw baseline manifest text.' },
        afterContent: { type: 'string', description: 'Optional raw candidate manifest text.' },
        beforeFileName: { type: 'string', description: 'Optional filename hint for beforeContent.' },
        afterFileName: { type: 'string', description: 'Optional filename hint for afterContent.' },
      },
    },
  },
  {
    name: 'verify_compliance_receipt',
    description:
      'Offline cryptographic SHA-256 verification of a Meridian ComplianceAuditReceipt against a local manifest file or raw content to prove zero tampering.',
    inputSchema: {
      type: 'object',
      required: ['receipt'],
      properties: {
        manifestPath: { type: 'string', description: 'Local path to the audited manifest file.' },
        manifestContent: { type: 'string', description: 'Optional raw manifest text instead of manifestPath.' },
        receipt: {
          type: 'object',
          description: 'ComplianceAuditReceipt JSON object returned by scan_project_manifest.',
        },
      },
    },
  },
  {
    name: 'query_relate_cypher',
    description:
      'Execute a read-only Cypher 25 query directly against either a committed/persisted native `.rl` Relate database (`dbPath`) or the loaded project manifest graph.',
    inputSchema: {
      type: 'object',
      required: ['cypher'],
      properties: {
        dbPath: {
          type: 'string',
          description: 'Optional path to a native single-file Relate `.rl` database (e.g. data/northstar_storefront.rl).',
        },
        manifestPath: { type: 'string' },
        manifestContent: { type: 'string' },
        fileName: { type: 'string' },
        cypher: {
          type: 'string',
          description: 'Read-only Cypher 25 query (e.g. MATCH (n:StrictLicense) RETURN n.name, n.license).',
        },
      },
    },
  },
];

let cachedContext: LoadedNodeRelateContext | null = null;

async function resolveContext(args: Record<string, unknown>): Promise<LoadedNodeRelateContext> {
  const manifestPath = typeof args.manifestPath === 'string' ? args.manifestPath.trim() : '';
  const manifestContent = typeof args.manifestContent === 'string' ? args.manifestContent : '';
  const fileNameHint =
    typeof args.fileName === 'string' && args.fileName.trim()
      ? args.fileName.trim()
      : 'package-lock.json';

  if (manifestPath) {
    const file = readSafeManifestFile(manifestPath);
    cachedContext = await loadManifestIntoNodeRelate(file.rawText, file.fileName);
    return cachedContext;
  }

  if (manifestContent.trim()) {
    cachedContext = await loadManifestIntoNodeRelate(manifestContent, fileNameHint);
    return cachedContext;
  }

  if (cachedContext) {
    return cachedContext;
  }

  const fallback = readSafeManifestFile('sample-test-project-lock.json');
  cachedContext = await loadManifestIntoNodeRelate(fallback.rawText, fallback.fileName);
  return cachedContext;
}

function okTextPayload(data: unknown) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export async function handleMcpRequest(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null;

  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') {
    return null;
  }

  try {
    if (msg.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: 'meridian-relate-mcp',
            version: '2.0.0',
          },
        },
      };
    }

    if (msg.method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (msg.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };
    }

    if (msg.method === 'tools/call') {
      const params = msg.params ?? {};
      const toolName = String(params.name ?? '');
      const args = (
        params.arguments && typeof params.arguments === 'object' ? params.arguments : {}
      ) as Record<string, unknown>;

      if (toolName === 'scan_project_manifest') {
        const ctx = await resolveContext(args);
        const audit = runProjectRiskAudit(ctx.executor);
        const receipt = await generateComplianceReceipt({
          projectName: ctx.parsed.projectName,
          formatLabel: ctx.parsed.formatLabel,
          rawManifestText: ctx.rawText,
          report: audit,
        });
        const persistPath =
          (typeof args.persistDbPath === 'string' && args.persistDbPath.trim()) ||
          DEFAULT_PERSIST_DB_PATH;
        let persistedStore: { snapshotId: string; findingsRecorded: number; dbPath: string } | null =
          null;
        if (persistPath) {
          persistedStore = appendAuditSnapshotToRl(persistPath, {
            receipt,
            report: audit,
            projectName: ctx.parsed.projectName,
            formatLabel: ctx.parsed.formatLabel,
          });
        }

        const zeroLeak = isZeroLeakActive(args);
        const rawPayload = {
          projectName: ctx.parsed.projectName,
          format: ctx.parsed.formatLabel,
          engine: 'Relate by Neo4j (@relate/relate + @relate/relate-wasm)',
          privacy: zeroLeak
            ? 'Zero-Leak Redaction Mode active — 0 bytes uploaded, private project/scoped names redacted from MCP reply'
            : '0 bytes uploaded — 100% local in-memory / .rl graph',
          zeroLeakMode: zeroLeak,
          complianceReceipt: receipt,
          persistedStore,
          summary: audit.plainEnglishHeadline,
          counts: {
            totalLibraries: audit.totalLibraries,
            strictLicenses: audit.strictLicenseCount,
            reviewLicenses: audit.reviewLicenseCount,
            duplicateGroups: audit.duplicateGroupCount,
            circularLoops: audit.circularLoopCount,
            topBlastRadius: audit.topBlastRadiusCount,
          },
          findings: audit.findings.map((f) => ({
            severity: f.severity,
            category: f.category,
            title: f.title,
            explanation: f.plainEnglishSummary,
            whyItMatters: f.whyItMatters,
            path: f.pathNames,
            recommendedCutPoint: f.recommendedCutPoint ?? null,
            cypherQuery: f.cypherUsed,
          })),
        };

        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload(
            zeroLeak ? redactPayloadDeep(rawPayload, ctx.parsed.projectName) : rawPayload
          ),
        };
      }

      if (toolName === 'pre_install_license_gate') {
        const ctx = await resolveContext(args);
        const zeroLeak = isZeroLeakActive(args);
        const rawDeps = Array.isArray(args.transitiveDeps) ? args.transitiveDeps : [];
        const transitiveDeps: CandidateTransitiveDep[] = rawDeps
          .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
          .map((d) => ({
            name: String(d.name ?? ''),
            version: typeof d.version === 'string' ? d.version : undefined,
            license: typeof d.license === 'string' ? d.license : undefined,
          }))
          .filter((d) => d.name.trim().length > 0);

        const gate = evaluatePreInstallGate(ctx.executor, {
          packageName: String(args.packageName ?? ''),
          version: typeof args.version === 'string' ? args.version : undefined,
          license: typeof args.license === 'string' ? args.license : undefined,
          parentLibraryName:
            typeof args.parentLibraryName === 'string' ? args.parentLibraryName : undefined,
          transitiveDeps,
        });

        const payload = {
          engine: 'Relate by Neo4j ACID Pre-Install Gate',
          zeroLeakMode: zeroLeak,
          ...gate,
        };
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload(
            zeroLeak ? redactPayloadDeep(payload, ctx.parsed.projectName) : payload
          ),
        };
      }

      if (toolName === 'prove_compliant_swap') {
        const ctx = await resolveContext(args);
        const zeroLeak = isZeroLeakActive(args);
        const targetLibrary = String(args.targetLibrary ?? '').trim();
        if (!targetLibrary) {
          throw new Error('Provide a targetLibrary to prove a compliant replacement swap.');
        }
        const riskContextNames = Array.isArray(args.riskContextNames)
          ? args.riskContextNames.map((v) => String(v))
          : [];
        const proof = proveCompliantSwap(ctx.executor, {
          targetLibrary,
          riskContextNames,
          ecosystem: detectEcosystemFromFormat(ctx.parsed.formatLabel),
        });
        const payload = {
          engine: 'Relate by Neo4j Hybrid Vector Index + ACID Swap Prover',
          zeroLeakMode: zeroLeak,
          ...proof,
        };
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload(
            zeroLeak ? redactPayloadDeep(payload, ctx.parsed.projectName) : payload
          ),
        };
      }

      if (toolName === 'simulate_cut_point') {
        const ctx = await resolveContext(args);
        const zeroLeak = isZeroLeakActive(args);
        const sim = simulateCutPointRemoval(ctx.executor, String(args.targetLibrary ?? ''));
        const payload = {
          engine: 'Relate by Neo4j ACID Cut-Point Simulator',
          zeroLeakMode: zeroLeak,
          ...sim,
        };
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload(
            zeroLeak ? redactPayloadDeep(payload, ctx.parsed.projectName) : payload
          ),
        };
      }

      if (toolName === 'export_clean_manifest') {
        const ctx = await resolveContext(args);
        const zeroLeak = isZeroLeakActive(args);
        const outputPathArg = typeof args.outputPath === 'string' ? args.outputPath.trim() : '';
        const swapTarget = typeof args.swapTarget === 'string' ? args.swapTarget.trim() : '';
        const swapRep =
          args.swapReplacement && typeof args.swapReplacement === 'object'
            ? (args.swapReplacement as { name?: string; version?: string; license?: string })
            : null;

        const maybeWriteToDisk = (content: string, defaultFileName: string): string | null => {
          if (!outputPathArg) return null;
          const safeTarget = resolveSafeOutputPath(outputPathArg);
          const finalPath =
            fs.existsSync(safeTarget) && fs.statSync(safeTarget).isDirectory()
              ? path.join(safeTarget, defaultFileName)
              : safeTarget;
          fs.mkdirSync(path.dirname(finalPath), { recursive: true });
          fs.writeFileSync(finalPath, content, 'utf8');
          return finalPath;
        };

        if (swapTarget && swapRep?.name) {
          const cutSim = simulateCutPointRemoval(ctx.executor, swapTarget);
          const additionalRemovals = cutSim.disconnectedLibraries.map((name) => ({
            baseName: name.split(/\s+/)[0] || name,
            displayName: name,
          }));
          const swapped = buildSwappedManifestExport({
            source: {
              fileName: ctx.fileName,
              rawText: ctx.rawText,
              format: ctx.parsed.format,
              formatLabel: ctx.parsed.formatLabel,
              initialNodes: ctx.parsed.nodes,
            },
            targetBaseName: swapTarget,
            replacement: {
              name: String(swapRep.name),
              version: String(swapRep.version ?? '1.0.0'),
              license: String(swapRep.license ?? 'MIT'),
            },
            additionalRemovals,
            survivingNodes: ctx.nodes,
            fallbackProjectName: ctx.parsed.projectName,
          });
          const writtenPath = maybeWriteToDisk(swapped.content, swapped.fileName);
          const contentSha256 = crypto.createHash('sha256').update(swapped.content).digest('hex');
          const omitContent = Boolean(writtenPath || zeroLeak);
          return {
            jsonrpc: '2.0',
            id,
            result: okTextPayload({
              mode: 'proven-swap',
              fileName: swapped.fileName,
              writtenPath,
              contentSha256,
              zeroLeakMode: zeroLeak,
              swappedFrom: swapped.swappedFrom,
              swappedTo: swapped.swappedTo,
              replacementLicense: swapped.replacementLicense,
              removedLibraries: swapped.removedNames,
              keptCount: swapped.keptCount,
              ...(omitContent
                ? {
                    contentOmittedForPrivacy: true,
                    note: writtenPath
                      ? `Swapped manifest written locally to ${writtenPath} (0 raw manifest bytes returned in MCP JSON).`
                      : 'Raw manifest bytes omitted because --zero-leak mode is enabled. Supply outputPath to write directly to local disk.',
                  }
                : { content: swapped.content }),
            }),
          };
        }

        const plan = planRiskCleanup(ctx.executor, ctx.nodes);
        const removeSet = new Set(plan.nodeIdsToRemove);
        const surviving = ctx.nodes.filter((n) => !removeSet.has(n.internalId));
        const cleaned = buildCleanedManifestExport(
          {
            fileName: ctx.fileName,
            rawText: ctx.rawText,
            format: ctx.parsed.format,
            formatLabel: ctx.parsed.formatLabel,
            initialNodes: ctx.parsed.nodes,
          },
          surviving,
          undefined,
          ctx.parsed.projectName
        );
        const writtenPath = maybeWriteToDisk(cleaned.content, cleaned.fileName);
        const contentSha256 = crypto.createHash('sha256').update(cleaned.content).digest('hex');
        const omitContent = Boolean(writtenPath || zeroLeak);
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload({
            mode: 'clean-strip',
            fileName: cleaned.fileName,
            writtenPath,
            contentSha256,
            zeroLeakMode: zeroLeak,
            removedCount: cleaned.removedCount,
            removedLibraries: cleaned.removedNames,
            keptCount: cleaned.keptCount,
            note: writtenPath
              ? `Clean draft written locally to ${writtenPath} (0 raw manifest bytes returned in MCP JSON).`
              : zeroLeak
                ? 'Raw manifest bytes omitted because --zero-leak mode is enabled. Supply outputPath to write directly to local disk.'
                : 'Clean starting draft with flagged license risks stripped — pair with replacing recommended cut-points in code before reinstalling.',
            ...(omitContent ? { contentOmittedForPrivacy: true } : { content: cleaned.content }),
          }),
        };
      }

      if (toolName === 'diff_manifest_releases') {
        let beforeRaw = typeof args.beforeContent === 'string' ? args.beforeContent : '';
        let beforeFileName =
          typeof args.beforeFileName === 'string' && args.beforeFileName.trim()
            ? args.beforeFileName.trim()
            : 'before-lock.json';
        if (!beforeRaw && typeof args.beforePath === 'string' && args.beforePath.trim()) {
          const f = readSafeManifestFile(args.beforePath.trim());
          beforeRaw = f.rawText;
          beforeFileName = f.fileName;
        }

        let afterRaw = typeof args.afterContent === 'string' ? args.afterContent : '';
        let afterFileName =
          typeof args.afterFileName === 'string' && args.afterFileName.trim()
            ? args.afterFileName.trim()
            : 'after-lock.json';
        if (!afterRaw && typeof args.afterPath === 'string' && args.afterPath.trim()) {
          const f = readSafeManifestFile(args.afterPath.trim());
          afterRaw = f.rawText;
          afterFileName = f.fileName;
        }

        if (!beforeRaw || !afterRaw) {
          throw new Error(
            'Provide both baseline (beforePath/beforeContent) and candidate (afterPath/afterContent) manifests.'
          );
        }

        const diff = await diffProjectManifests({
          beforeRaw,
          beforeFileName,
          afterRaw,
          afterFileName,
          auditGraph: (graph) => {
            const session = openNativeRelateStore(':memory:');
            try {
              ingestGraphBatchNative(session.conn, graph);
              return runProjectRiskAudit(session.executor);
            } finally {
              session.close();
            }
          },
        });

        const zeroLeak = isZeroLeakActive(args);
        const payload = {
          engine: 'Relate by Neo4j Cypher 25 Release Diff',
          zeroLeakMode: zeroLeak,
          ...diff,
        };
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload(
            zeroLeak ? redactPayloadDeep(payload, diff.after.projectName) : payload
          ),
        };
      }

      if (toolName === 'verify_compliance_receipt') {
        let rawText = typeof args.manifestContent === 'string' ? args.manifestContent : '';
        if (!rawText && typeof args.manifestPath === 'string' && args.manifestPath.trim()) {
          rawText = readSafeManifestFile(args.manifestPath.trim()).rawText;
        }
        const receipt = args.receipt as ComplianceAuditReceipt | undefined;
        if (!rawText || !receipt || !receipt.manifestSha256 || !receipt.verdictSha256) {
          throw new Error(
            'Provide manifestPath or manifestContent along with a valid ComplianceAuditReceipt object.'
          );
        }
        const verification = await verifyComplianceReceipt(rawText, receipt);
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload({
            receiptId: receipt.receiptId,
            ...verification,
          }),
        };
      }

      if (toolName === 'query_relate_cypher') {
        const cypher = String(args.cypher ?? '').trim();
        if (!cypher) {
          throw new Error('A non-empty read-only Cypher 25 query is required.');
        }

        const dbPath = typeof args.dbPath === 'string' ? args.dbPath.trim() : '';
        if (dbPath) {
          const res = queryRlDatabase(dbPath, cypher, null, true);
          if (res.error) throw new Error(res.error);
          return {
            jsonrpc: '2.0',
            id,
            result: okTextPayload({
              source: res.dbPath,
              engine: 'Relate by Neo4j (@relate/relate native .rl)',
              planOperators: res.planOperators,
              columns: res.columns,
              rowCount: res.rows.length,
              elapsedMs: res.elapsedMs,
              rows: res.rows.slice(0, 100),
            }),
          };
        }

        const ctx = await resolveContext(args);
        const res = ctx.executor.execute(cypher, undefined, { readOnly: true });
        if (res.error) {
          throw new Error(res.error);
        }
        return {
          jsonrpc: '2.0',
          id,
          result: okTextPayload({
            columns: res.columns,
            rowCount: res.rows.length,
            elapsedMs: res.elapsedMs,
            rows: res.rows.slice(0, 100),
          }),
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${msg.method}` },
    };
  } catch (err: unknown) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : 'Internal Meridian MCP error',
      },
    };
  }
}

function startStdioServer() {
  let buffer = Buffer.alloc(0);

  const writeMessage = (payload: JsonRpcResponse, useContentLength: boolean) => {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  process.stdin.on('data', async (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length > 0) {
      const headerStr = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
      if (headerStr.startsWith('Content-Length:')) {
        const sepIdx = buffer.indexOf('\r\n\r\n');
        if (sepIdx === -1) break;
        const headerPart = buffer.subarray(0, sepIdx).toString('utf8');
        const lenMatch = headerPart.match(/Content-Length:\s*(\d+)/i);
        if (!lenMatch) {
          buffer = buffer.subarray(sepIdx + 4);
          continue;
        }
        const contentLen = Number(lenMatch[1]);
        const bodyStart = sepIdx + 4;
        if (buffer.length < bodyStart + contentLen) break;
        const bodyStr = buffer.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
        buffer = buffer.subarray(bodyStart + contentLen);

        try {
          const msg = JSON.parse(bodyStr) as JsonRpcRequest;
          const resp = await handleMcpRequest(msg);
          if (resp) writeMessage(resp, true);
        } catch {
          writeMessage(
            { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
            true
          );
        }
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) break;
        const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!line) continue;

        try {
          const msg = JSON.parse(line) as JsonRpcRequest;
          const resp = await handleMcpRequest(msg);
          if (resp) writeMessage(resp, false);
        } catch {
          writeMessage(
            { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
            false
          );
        }
      }
    }
  });
}

const isDirectEntry =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectEntry) {
  startStdioServer();
}
