import type { ParsedLibraryNode, SupportedManifestFormat } from './dependencyParser';
import type { AuditExecutor } from './riskAudit';
import type { GraphNode } from './types';

export interface LoadedSourceManifest {
  fileName: string;
  rawText: string;
  format: SupportedManifestFormat;
  formatLabel: string;
  initialNodes: ParsedLibraryNode[];
}

export interface RemovedLibraryRef {
  baseName: string;
  version?: string;
  displayName: string;
}

export interface CleanExportResult {
  fileName: string;
  content: string;
  mimeType: string;
  removedCount: number;
  removedNames: string[];
  keptCount: number;
}

export interface RiskRemovalPlan {
  nodeIdsToRemove: number[];
  removedDisplayNames: string[];
  strictCleared: number;
  reviewCleared: number;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeJsonParse(raw: string): Record<string, unknown> {
  return JSON.parse(raw, (key, value) => (FORBIDDEN_KEYS.has(key) ? undefined : value)) as Record<
    string,
    unknown
  >;
}

export function buildCleanFileName(originalName: string): string {
  const rawBase = (originalName.trim().split(/[/\\]/).pop() ?? '').replace(/\.\.+/g, '.');
  const sanitized = rawBase
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/^-+/, '')
    .slice(0, 120);
  const trimmed = sanitized || 'project-lock.json';
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0) {
    return `${trimmed}-clean.txt`;
  }
  const stem = trimmed.slice(0, dotIdx);
  const ext = trimmed.slice(dotIdx);
  if (stem.endsWith('-clean')) {
    return trimmed;
  }
  return `${stem}-clean${ext}`;
}

export function getMimeTypeForFormat(format: SupportedManifestFormat): string {
  if (format === 'package-lock' || format === 'package-json') {
    return 'application/json;charset=utf-8';
  }
  return 'text/plain;charset=utf-8';
}

function normalizePkgKey(name: string): string {
  return name.trim().toLowerCase();
}

function extractPackageBaseFromNodeModulesPath(pkgPath: string): string {
  const normalized = pkgPath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('node_modules/');
  if (idx === -1) return normalized;
  return normalized.slice(idx + 'node_modules/'.length);
}

function buildRemovalMatcher(
  removed: RemovedLibraryRef[],
  survivingNodes?: Array<{ baseName: string; version?: string }>
) {
  const exactPairs = new Set<string>();
  const removedBaseCounts = new Map<string, number>();
  const survivingBases = new Set<string>();

  for (const item of survivingNodes ?? []) {
    survivingBases.add(normalizePkgKey(item.baseName));
  }

  for (const item of removed) {
    const base = normalizePkgKey(item.baseName);
    if (!base) continue;
    removedBaseCounts.set(base, (removedBaseCounts.get(base) ?? 0) + 1);
    if (item.version) {
      exactPairs.add(`${base}@${item.version.trim().toLowerCase()}`);
    }
  }

  const fullyRemovedBases = new Set<string>();
  for (const base of removedBaseCounts.keys()) {
    if (!survivingBases.has(base)) {
      fullyRemovedBases.add(base);
    }
  }

  return {
    isRemoved(baseName: string, version?: string): boolean {
      const base = normalizePkgKey(baseName);
      if (!base) return false;
      if (version && exactPairs.has(`${base}@${version.trim().toLowerCase()}`)) {
        return true;
      }
      return fullyRemovedBases.has(base);
    },
    isDependencyKeyRemoved(depName: string): boolean {
      return fullyRemovedBases.has(normalizePkgKey(depName));
    },
    fullyRemovedBases,
  };
}

function pruneDependencyRecord(
  record: unknown,
  isDepRemoved: (depName: string) => boolean
): void {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return;
  const obj = record as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (isDepRemoved(key)) {
      delete obj[key];
    }
  }
}

function cleanPackageLockV1Deps(
  deps: unknown,
  matcher: ReturnType<typeof buildRemovalMatcher>
): void {
  if (!deps || typeof deps !== 'object' || Array.isArray(deps)) return;
  const obj = deps as Record<string, Record<string, unknown>>;
  for (const key of Object.keys(obj)) {
    const entry = obj[key];
    const ver = typeof entry?.version === 'string' ? entry.version : undefined;
    if (matcher.isRemoved(key, ver)) {
      delete obj[key];
      continue;
    }
    if (entry && typeof entry === 'object') {
      pruneDependencyRecord(entry.requires, matcher.isDependencyKeyRemoved);
      if (entry.dependencies) {
        cleanPackageLockV1Deps(entry.dependencies, matcher);
      }
    }
  }
}

function cleanPackageLockJson(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const parsed = safeJsonParse(rawText);

  if (parsed.packages && typeof parsed.packages === 'object' && !Array.isArray(parsed.packages)) {
    const packages = parsed.packages as Record<string, Record<string, unknown>>;
    for (const pkgPath of Object.keys(packages)) {
      if (pkgPath === '') continue;
      const entry = packages[pkgPath];
      const baseName = extractPackageBaseFromNodeModulesPath(pkgPath);
      const ver = typeof entry?.version === 'string' ? entry.version : undefined;
      if (matcher.isRemoved(baseName, ver)) {
        delete packages[pkgPath];
      }
    }

    for (const pkgPath of Object.keys(packages)) {
      const entry = packages[pkgPath];
      if (!entry || typeof entry !== 'object') continue;
      pruneDependencyRecord(entry.dependencies, matcher.isDependencyKeyRemoved);
      pruneDependencyRecord(entry.devDependencies, matcher.isDependencyKeyRemoved);
      pruneDependencyRecord(entry.optionalDependencies, matcher.isDependencyKeyRemoved);
      pruneDependencyRecord(entry.peerDependencies, matcher.isDependencyKeyRemoved);
    }
  }

  if (parsed.dependencies) {
    cleanPackageLockV1Deps(parsed.dependencies, matcher);
  }

  return `${JSON.stringify(parsed, null, 2)}\n`;
}

function cleanPackageJson(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const parsed = safeJsonParse(rawText);
  pruneDependencyRecord(parsed.dependencies, matcher.isDependencyKeyRemoved);
  pruneDependencyRecord(parsed.devDependencies, matcher.isDependencyKeyRemoved);
  pruneDependencyRecord(parsed.optionalDependencies, matcher.isDependencyKeyRemoved);
  pruneDependencyRecord(parsed.peerDependencies, matcher.isDependencyKeyRemoved);
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

function cleanRequirementsTxt(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const lines = rawText.split(/\r?\n/);
  const kept = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('-')) return true;
    const match = trimmed.match(/^([A-Za-z0-9._-]+)(?:\[[^\]]+\])?\s*(?:==|>=|<=|~=|!=|>|<)?\s*([^\s;#]+)?/);
    if (!match) return true;
    const baseName = match[1];
    const ver = match[2];
    return !matcher.isRemoved(baseName, ver);
  });
  return `${kept.join('\n').replace(/\n+$/, '')}\n`;
}

function cleanCargoLock(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const parts = rawText.split(/(?=\[\[package\]\])/);
  const keptBlocks: string[] = [];

  for (const part of parts) {
    if (!part.trimStart().startsWith('[[package]]')) {
      keptBlocks.push(part);
      continue;
    }
    const nameMatch = part.match(/^\s*name\s*=\s*"([^"]+)"/m);
    const verMatch = part.match(/^\s*version\s*=\s*"([^"]+)"/m);
    const pkgName = nameMatch?.[1] ?? '';
    const pkgVer = verMatch?.[1];
    if (pkgName && matcher.isRemoved(pkgName, pkgVer)) {
      continue;
    }

    // Prune references to removed crates inside dependencies = [ ... ] (both inline and multi-line)
    const cleanedBlock = part.replace(/dependencies\s*=\s*\[([\s\S]*?)\]/g, (_full, inner: string) => {
      const multiline = inner.includes('\n');
      const items: string[] = [];
      const itemRegex = /"([A-Za-z0-9._-]+)(?:\s+([^"\s]+))?"/g;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(inner)) !== null) {
        if (!matcher.isRemoved(m[1], m[2])) {
          items.push(m[0]);
        }
      }
      if (items.length === 0) return 'dependencies = []';
      if (multiline) {
        return `dependencies = [\n${items.map((it) => `  ${it},`).join('\n')}\n]`;
      }
      return `dependencies = [${items.join(', ')}]`;
    });
    keptBlocks.push(cleanedBlock);
  }

  return `${keptBlocks.join('').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

function extractYarnHeaderPackageName(header: string): string {
  const firstSpec = header.split(',')[0].trim().replace(/^["']|["']$/g, '').replace(/:$/, '');
  if (firstSpec.startsWith('@')) {
    const secondAt = firstSpec.indexOf('@', 1);
    return secondAt > 0 ? firstSpec.slice(0, secondAt) : firstSpec;
  }
  const atIdx = firstSpec.indexOf('@');
  return atIdx > 0 ? firstSpec.slice(0, atIdx) : firstSpec;
}

function cleanYarnLock(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const blocks = rawText.split(/\r?\n\r?\n/);
  const keptBlocks: string[] = [];

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#') || trimmed.startsWith('__metadata:')) {
      keptBlocks.push(block);
      continue;
    }

    const lines = block.split(/\r?\n/);
    const headerLine = lines[0] ?? '';
    const baseName = extractYarnHeaderPackageName(headerLine);
    const verLine = lines.find((l) => /^\s+version\s+["']?([^"'\s]+)/.test(l));
    const ver = verLine?.match(/^\s+version\s+["']?([^"'\s]+)/)?.[1];

    if (baseName && matcher.isRemoved(baseName, ver)) {
      continue;
    }

    let inDepsSection = false;
    const cleanedLines = lines.filter((line) => {
      if (/^\s{2}(dependencies|optionalDependencies):\s*$/.test(line)) {
        inDepsSection = true;
        return true;
      }
      if (/^\s{2}[A-Za-z]/.test(line) && !/^\s{4}/.test(line)) {
        inDepsSection = false;
      }
      if (inDepsSection && /^\s{4}/.test(line)) {
        const depMatch = line.match(/^\s+["']?(@?[A-Za-z0-9._/-]+)["']?\s+/);
        if (depMatch && matcher.isDependencyKeyRemoved(depMatch[1])) {
          return false;
        }
      }
      return true;
    });

    keptBlocks.push(cleanedLines.join('\n'));
  }

  return `${keptBlocks.join('\n\n')}\n`;
}

function cleanPnpmLock(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const lines = rawText.split(/\r?\n/);
  const output: string[] = [];
  let skipIndent: number | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;

    if (skipIndent !== null) {
      if (trimmed === '' || indent > skipIndent) {
        continue;
      }
      skipIndent = null;
    }

    // Match YAML keys under packages:/snapshots:/dependencies: like "  legacy-pdf-core@0.9.4:" or "  /legacy-pdf-core@0.9.4:" or "    legacy-pdf-core: 0.9.4"
    const keyMatch = trimmed.match(/^['"]?\/?(@?[A-Za-z0-9._/-]+?)(?:@([^:'"\s(]+))?['"]?\s*:/);
    if (keyMatch && indent >= 2) {
      const candidateName = keyMatch[1];
      const candidateVer = keyMatch[2];
      if (matcher.isRemoved(candidateName, candidateVer)) {
        skipIndent = indent;
        continue;
      }
    }

    output.push(line);
  }

  return `${output.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

function cleanPlainList(
  rawText: string,
  matcher: ReturnType<typeof buildRemovalMatcher>
): string {
  const lines = rawText.split(/\r?\n/);
  const kept = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return true;
    const segments = trimmed.split(/->|→|depends on/i).map((s) => s.trim());
    for (const seg of segments) {
      const cleaned = seg.replace(/\([^)]*\)/g, '').trim();
      const atIdx = cleaned.lastIndexOf('@');
      const fullBase = (atIdx > 0 ? cleaned.slice(0, atIdx) : cleaned).trim();
      const ver = atIdx > 0 ? cleaned.slice(atIdx + 1).trim() : undefined;
      if (fullBase && matcher.isRemoved(fullBase, ver)) {
        return false;
      }
      const nameToken = cleaned.split(/\s+|@/)[0];
      if (nameToken && matcher.isRemoved(nameToken, ver)) {
        return false;
      }
    }
    return true;
  });
  return `${kept.join('\n').replace(/\n+$/, '')}\n`;
}

/**
 * Computes which nodes in the live Relate graph should be removed to clear all
 * strict & review license risks cleanly:
 * - Removes every StrictLicense & ReviewLicense library
 * - Removes any clean single-purpose cut-point bridge whose only purpose was pulling in risky libraries
 * - Removes any deeper libraries that become disconnected from the root app after cutting those nodes
 */
export function planRiskCleanup(
  executor: AuditExecutor,
  allNodes: GraphNode[]
): RiskRemovalPlan {
  const riskyNodes = allNodes.filter(
    (n) => n.primaryLabel === 'StrictLicense' || n.primaryLabel === 'ReviewLicense'
  );
  const strictCleared = riskyNodes.filter((n) => n.primaryLabel === 'StrictLicense').length;
  const reviewCleared = riskyNodes.filter((n) => n.primaryLabel === 'ReviewLicense').length;

  if (riskyNodes.length === 0) {
    return {
      nodeIdsToRemove: [],
      removedDisplayNames: [],
      strictCleared: 0,
      reviewCleared: 0,
    };
  }

  const removeSet = new Set<number>(riskyNodes.map((n) => n.internalId));

  // Query Relate for every directed DEPENDS_ON edge in the live graph
  const edgeRes = executor.execute(
    `MATCH (a)-[:DEPENDS_ON]->(b) RETURN id(a) AS fromId, id(b) AS toId`,
    null,
    { readOnly: true, silentTelemetry: true }
  );

  const outgoing = new Map<number, number[]>();
  const incoming = new Map<number, number[]>();
  for (const row of edgeRes.rows) {
    const fromId = Number(row.fromId);
    const toId = Number(row.toId);
    if (!Number.isFinite(fromId) || !Number.isFinite(toId)) continue;
    const out = outgoing.get(fromId) ?? [];
    out.push(toId);
    outgoing.set(fromId, out);
    const inc = incoming.get(toId) ?? [];
    inc.push(fromId);
    incoming.set(toId, inc);
  }

  const rootNode = allNodes.find((n) => n.primaryLabel === 'YourApp' || Boolean(n.properties.isRoot));

  // Iteratively prune any non-root bridge node that ONLY depended on now-removed libraries
  // and has no safe dependents relying on it beyond its single parent chain.
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of allNodes) {
      if (removeSet.has(node.internalId)) continue;
      if (rootNode && node.internalId === rootNode.internalId) continue;
      const deps = outgoing.get(node.internalId) ?? [];
      if (deps.length === 0) continue;
      const allDepsRemoved = deps.every((d) => removeSet.has(d));
      const parents = (incoming.get(node.internalId) ?? []).filter((p) => !removeSet.has(p));
      if (allDepsRemoved && parents.length <= 1) {
        removeSet.add(node.internalId);
        changed = true;
      }
    }
  }

  // If there is a root app, also prune any deeper libraries that are now unreachable from root
  if (rootNode) {
    const reachable = new Set<number>([rootNode.internalId]);
    const queue = [rootNode.internalId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const next of outgoing.get(cur) ?? []) {
        if (removeSet.has(next) || reachable.has(next)) continue;
        reachable.add(next);
        queue.push(next);
      }
    }
    for (const node of allNodes) {
      if (!reachable.has(node.internalId)) {
        removeSet.add(node.internalId);
      }
    }
  }

  const nodeMap = new Map(allNodes.map((n) => [n.internalId, n]));
  const nodeIdsToRemove = Array.from(removeSet);
  const removedDisplayNames = nodeIdsToRemove
    .map((id) => nodeMap.get(id)?.name)
    .filter((name): name is string => Boolean(name));

  return {
    nodeIdsToRemove,
    removedDisplayNames,
    strictCleared,
    reviewCleared,
  };
}

/**
 * Generates an exported project file in the exact same format and content as
 * the user's loaded file, with ONLY the removed/risky libraries pruned cleanly.
 */
export function buildCleanedManifestExport(
  source: LoadedSourceManifest | null,
  survivingNodes: GraphNode[],
  explicitRemovals?: RemovedLibraryRef[],
  fallbackProjectName?: string | null
): CleanExportResult {
  const survivingRefs = survivingNodes
    .filter((n) => n.primaryLabel !== 'YourApp' && !n.properties.isRoot)
    .map((n) => ({
      baseName: String(n.properties.baseName ?? n.name.split(' ')[0] ?? n.name),
      version: n.properties.version ? String(n.properties.version) : undefined,
      displayName: n.name,
    }));

  // If no source file was uploaded (manually created map), export a clean package.json
  if (!source) {
    const deps: Record<string, string> = {};
    for (const item of survivingRefs) {
      deps[item.baseName] = item.version || 'latest';
    }
    const cleanJson = `${JSON.stringify(
      {
        name: (fallbackProjectName || 'meridian-clean-project')
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, '-'),
        version: '1.0.0',
        dependencies: deps,
      },
      null,
      2
    )}\n`;
    return {
      fileName: 'meridian-project-clean.json',
      content: cleanJson,
      mimeType: 'application/json;charset=utf-8',
      removedCount: explicitRemovals?.length ?? 0,
      removedNames: (explicitRemovals ?? []).map((r) => r.displayName),
      keptCount: survivingRefs.length,
    };
  }

  const survivingKeySet = new Set(
    survivingRefs.map((r) => `${normalizePkgKey(r.baseName)}@${(r.version ?? '').toLowerCase()}`)
  );

  const inferredRemovals: RemovedLibraryRef[] = [];
  if (survivingNodes.length > 0) {
    for (const orig of source.initialNodes) {
      if (orig.isRoot) continue;
      const key = `${normalizePkgKey(orig.baseName)}@${orig.version.toLowerCase()}`;
      if (!survivingKeySet.has(key)) {
        inferredRemovals.push({
          baseName: orig.baseName,
          version: orig.version,
          displayName: orig.displayName,
        });
      }
    }
  }

  const combinedMap = new Map<string, RemovedLibraryRef>();
  for (const item of [...inferredRemovals, ...(explicitRemovals ?? [])]) {
    const key = `${normalizePkgKey(item.baseName)}@${(item.version ?? '').toLowerCase()}`;
    if (!combinedMap.has(key)) {
      combinedMap.set(key, item);
    }
  }

  const removedList = Array.from(combinedMap.values());
  const effectiveSurviving =
    survivingNodes.length > 0
      ? survivingRefs
      : source.initialNodes
          .filter((orig) => {
            if (orig.isRoot) return false;
            const key = `${normalizePkgKey(orig.baseName)}@${orig.version.toLowerCase()}`;
            const baseOnlyKey = `${normalizePkgKey(orig.baseName)}@`;
            return !combinedMap.has(key) && !combinedMap.has(baseOnlyKey);
          })
          .map((orig) => ({
            baseName: orig.baseName,
            version: orig.version,
            displayName: orig.displayName,
          }));
  const matcher = buildRemovalMatcher(removedList, effectiveSurviving);

  let cleanedContent = source.rawText;
  try {
    switch (source.format) {
      case 'package-lock':
        cleanedContent = cleanPackageLockJson(source.rawText, matcher);
        break;
      case 'package-json':
        cleanedContent = cleanPackageJson(source.rawText, matcher);
        break;
      case 'requirements-txt':
        cleanedContent = cleanRequirementsTxt(source.rawText, matcher);
        break;
      case 'cargo-lock':
        cleanedContent = cleanCargoLock(source.rawText, matcher);
        break;
      case 'yarn-lock':
        cleanedContent = cleanYarnLock(source.rawText, matcher);
        break;
      case 'pnpm-lock':
        cleanedContent = cleanPnpmLock(source.rawText, matcher);
        break;
      case 'plain-list':
      default:
        cleanedContent = cleanPlainList(source.rawText, matcher);
        break;
    }
  } catch {
    cleanedContent = source.rawText;
  }

  return {
    fileName: buildCleanFileName(source.fileName),
    content: cleanedContent,
    mimeType: getMimeTypeForFormat(source.format),
    removedCount: removedList.length,
    removedNames: removedList.map((r) => r.displayName),
    keptCount: survivingRefs.length,
  };
}

export interface SwappedExportResult {
  fileName: string;
  content: string;
  mimeType: string;
  swappedFrom: string;
  swappedTo: string;
  replacementLicense: string;
  removedNames: string[];
  keptCount: number;
}

function buildSwappedFileName(originalName: string, replacementName: string): string {
  const safeRep = replacementName.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 32);
  const rawBase = (originalName.trim().split(/[/\\]/).pop() ?? '').replace(/\.\.+/g, '.');
  const sanitized = rawBase
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/^-+/, '')
    .slice(0, 100);
  const trimmed = sanitized || 'project-lock.json';
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0) {
    return `${trimmed}-swapped-${safeRep}.txt`;
  }
  const stem = trimmed.slice(0, dotIdx);
  const ext = trimmed.slice(dotIdx);
  return `${stem}-swapped-${safeRep}${ext}`;
}

/**
 * Applies a Relate Vector + ACID Proven Safe Swap directly to the user's manifest:
 * removes the target risky package (and any exclusive risky transitive nodes passed in
 * `additionalRemovals`) and substitutes the permissive MIT/Apache/BSD replacement in place.
 */
export function buildSwappedManifestExport(options: {
  source: LoadedSourceManifest | null;
  targetBaseName: string;
  replacement: { name: string; version: string; license: string };
  additionalRemovals?: RemovedLibraryRef[];
  survivingNodes?: GraphNode[];
  fallbackProjectName?: string | null;
}): SwappedExportResult {
  const { source, targetBaseName, replacement } = options;
  const targetClean = targetBaseName.trim().split(/\s+/)[0] || targetBaseName.trim();
  const targetLower = normalizePkgKey(targetClean);
  const repName = replacement.name.trim();
  const repVersion = replacement.version.trim() || '1.0.0';

  const removals: RemovedLibraryRef[] = [
    { baseName: targetClean, displayName: targetClean },
    ...(options.additionalRemovals ?? []),
  ];

  // Fallback when no raw file was uploaded
  if (!source) {
    const surviving = (options.survivingNodes ?? []).filter(
      (n) =>
        n.primaryLabel !== 'YourApp' &&
        !n.properties.isRoot &&
        normalizePkgKey(String(n.properties.baseName ?? n.name)) !== targetLower
    );
    const deps: Record<string, string> = {};
    for (const n of surviving) {
      const base = String(n.properties.baseName ?? n.name.split(' ')[0]);
      deps[base] = String(n.properties.version ?? 'latest');
    }
    deps[repName] = `^${repVersion}`;
    return {
      fileName: `meridian-swapped-${repName.replace(/[^A-Za-z0-9._-]+/g, '-')}.json`,
      content: `${JSON.stringify(
        {
          name: (options.fallbackProjectName || 'meridian-project')
            .toLowerCase()
            .replace(/[^a-z0-9._-]+/g, '-'),
          version: '1.0.0',
          dependencies: deps,
        },
        null,
        2
      )}\n`,
      mimeType: 'application/json;charset=utf-8',
      swappedFrom: targetClean,
      swappedTo: `${repName}@${repVersion}`,
      replacementLicense: replacement.license,
      removedNames: removals.map((r) => r.displayName),
      keptCount: Object.keys(deps).length,
    };
  }

  const matcher = buildRemovalMatcher(removals, []);
  const fileName = buildSwappedFileName(source.fileName, repName);
  const mimeType = getMimeTypeForFormat(source.format);

  try {
    if (source.format === 'package-lock') {
      const parsed = safeJsonParse(source.rawText);
      let injectedParent = false;

      if (parsed.packages && typeof parsed.packages === 'object' && !Array.isArray(parsed.packages)) {
        const packages = parsed.packages as Record<string, Record<string, unknown>>;

        // Rewire any parent entry that referenced the target to point to the proven replacement
        for (const [pkgPath, entry] of Object.entries(packages)) {
          if (!entry || typeof entry !== 'object') continue;
          const buckets = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;
          for (const bucketName of buckets) {
            const bucket = entry[bucketName];
            if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
            const rec = bucket as Record<string, unknown>;
            for (const depKey of Object.keys(rec)) {
              if (normalizePkgKey(depKey) === targetLower) {
                delete rec[depKey];
                rec[repName] = `^${repVersion}`;
                injectedParent = true;
              } else if (matcher.isDependencyKeyRemoved(depKey)) {
                delete rec[depKey];
              }
            }
          }
          if (pkgPath !== '') {
            const base = extractPackageBaseFromNodeModulesPath(pkgPath);
            const ver = typeof entry.version === 'string' ? entry.version : undefined;
            if (matcher.isRemoved(base, ver)) {
              delete packages[pkgPath];
            }
          }
        }

        // If target wasn't referenced directly by any remaining parent, wire replacement to root ''
        if (!injectedParent && packages['']) {
          const rootDeps = (packages[''].dependencies ?? {}) as Record<string, unknown>;
          rootDeps[repName] = `^${repVersion}`;
          packages[''].dependencies = rootDeps;
        }

        // Register the proven permissive replacement node inside packages
        packages[`node_modules/${repName}`] = {
          version: repVersion,
          license: replacement.license,
        };
      } else if (parsed.dependencies && typeof parsed.dependencies === 'object') {
        cleanPackageLockV1Deps(parsed.dependencies, matcher);
        (parsed.dependencies as Record<string, unknown>)[repName] = {
          version: repVersion,
          license: replacement.license,
        };
      }

      return {
        fileName,
        content: `${JSON.stringify(parsed, null, 2)}\n`,
        mimeType,
        swappedFrom: targetClean,
        swappedTo: `${repName}@${repVersion}`,
        replacementLicense: replacement.license,
        removedNames: removals.map((r) => r.displayName),
        keptCount: Math.max(1, source.initialNodes.length - removals.length),
      };
    }

    if (source.format === 'package-json') {
      const parsed = safeJsonParse(source.rawText);
      const buckets = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;
      let injected = false;
      for (const b of buckets) {
        const rec = parsed[b];
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
        const obj = rec as Record<string, unknown>;
        for (const key of Object.keys(obj)) {
          if (normalizePkgKey(key) === targetLower) {
            delete obj[key];
            obj[repName] = `^${repVersion}`;
            injected = true;
          } else if (matcher.isDependencyKeyRemoved(key)) {
            delete obj[key];
          }
        }
      }
      if (!injected) {
        const deps = (parsed.dependencies ?? {}) as Record<string, unknown>;
        deps[repName] = `^${repVersion}`;
        parsed.dependencies = deps;
      }
      return {
        fileName,
        content: `${JSON.stringify(parsed, null, 2)}\n`,
        mimeType,
        swappedFrom: targetClean,
        swappedTo: `${repName}@${repVersion}`,
        replacementLicense: replacement.license,
        removedNames: removals.map((r) => r.displayName),
        keptCount: Math.max(1, source.initialNodes.length - removals.length),
      };
    }

    if (source.format === 'requirements-txt') {
      const lines = source.rawText.split(/\r?\n/);
      let replaced = false;
      const out: string[] = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('-')) {
          out.push(line);
          continue;
        }
        const match = trimmed.match(/^([A-Za-z0-9._-]+)/);
        const base = match?.[1] ?? '';
        if (normalizePkgKey(base) === targetLower) {
          out.push(`${repName}==${repVersion}  # Meridian proven safe swap (${replacement.license})`);
          replaced = true;
        } else if (!matcher.isRemoved(base)) {
          out.push(line);
        }
      }
      if (!replaced) {
        out.push(`${repName}==${repVersion}  # Meridian proven safe swap (${replacement.license})`);
      }
      return {
        fileName,
        content: `${out.join('\n').replace(/\n+$/, '')}\n`,
        mimeType,
        swappedFrom: targetClean,
        swappedTo: `${repName}==${repVersion}`,
        replacementLicense: replacement.license,
        removedNames: removals.map((r) => r.displayName),
        keptCount: Math.max(1, source.initialNodes.length - removals.length),
      };
    }

    if (source.format === 'cargo-lock') {
      const parts = source.rawText.split(/(?=\[\[package\]\])/);
      const keptBlocks: string[] = [];
      let injectedParent = false;
      const repEntry = `"${repName} ${repVersion}"`;

      for (const part of parts) {
        if (!part.trimStart().startsWith('[[package]]')) {
          if (part.length > 0) keptBlocks.push(part);
          continue;
        }
        const nameMatch = part.match(/^\s*name\s*=\s*"([^"]+)"/m);
        const verMatch = part.match(/^\s*version\s*=\s*"([^"]+)"/m);
        const pkgName = nameMatch?.[1] ?? '';
        const pkgVer = verMatch?.[1];
        if (pkgName && (normalizePkgKey(pkgName) === targetLower || matcher.isRemoved(pkgName, pkgVer))) {
          continue;
        }

        const rewrittenBlock = part.replace(/dependencies\s*=\s*\[([\s\S]*?)\]/g, (_full, inner: string) => {
          const multiline = inner.includes('\n');
          const items: string[] = [];
          const seen = new Set<string>();
          const itemRegex = /"([A-Za-z0-9._-]+)(?:\s+([^"\s]+))?"/g;
          let m: RegExpExecArray | null;
          while ((m = itemRegex.exec(inner)) !== null) {
            const depName = m[1];
            const depVer = m[2];
            if (normalizePkgKey(depName) === targetLower) {
              if (!seen.has(repEntry)) {
                items.push(repEntry);
                seen.add(repEntry);
              }
              injectedParent = true;
            } else if (!matcher.isRemoved(depName, depVer)) {
              if (!seen.has(m[0])) {
                items.push(m[0]);
                seen.add(m[0]);
              }
            }
          }
          if (items.length === 0) return 'dependencies = []';
          if (multiline) {
            return `dependencies = [\n${items.map((it) => `  ${it},`).join('\n')}\n]`;
          }
          return `dependencies = [${items.join(', ')}]`;
        });
        keptBlocks.push(rewrittenBlock);
      }

      if (!injectedParent) {
        const firstPkgIdx = keptBlocks.findIndex((b) => b.trimStart().startsWith('[[package]]'));
        if (firstPkgIdx >= 0) {
          const block = keptBlocks[firstPkgIdx];
          if (/dependencies\s*=\s*\[/.test(block)) {
            keptBlocks[firstPkgIdx] = block.replace(/dependencies\s*=\s*\[/, `dependencies = [${repEntry}, `);
          } else {
            keptBlocks[firstPkgIdx] = `${block.trimEnd()}\ndependencies = [${repEntry}]\n\n`;
          }
        }
      }

      const replacementBlock = [
        '[[package]]',
        `name = "${repName}"`,
        `version = "${repVersion}"`,
        `license = "${replacement.license}"`,
      ].join('\n');

      const body = `${keptBlocks.join('').replace(/\n{3,}/g, '\n\n').trimEnd()}\n\n${replacementBlock}\n`;
      return {
        fileName,
        content: body,
        mimeType,
        swappedFrom: targetClean,
        swappedTo: `${repName}@${repVersion}`,
        replacementLicense: replacement.license,
        removedNames: removals.map((r) => r.displayName),
        keptCount: Math.max(1, source.initialNodes.length - removals.length + 1),
      };
    }

    // Fallback for plain text / yarn / pnpm: clean removed target and append replacement note
    const cleaned = buildCleanedManifestExport(source, [], removals, options.fallbackProjectName);
    const suffix =
      source.format === 'plain-list'
        ? `${options.fallbackProjectName || 'Your App'} -> ${repName}@${repVersion} (${replacement.license})\n`
        : `# Meridian proven safe swap: replaced ${targetClean} with ${repName}@${repVersion} (${replacement.license})\n`;
    return {
      fileName,
      content: `${cleaned.content.trimEnd()}\n${suffix}`,
      mimeType,
      swappedFrom: targetClean,
      swappedTo: `${repName}@${repVersion}`,
      replacementLicense: replacement.license,
      removedNames: removals.map((r) => r.displayName),
      keptCount: Math.max(1, cleaned.keptCount + 1),
    };
  } catch {
    const cleaned = buildCleanedManifestExport(source, [], removals, options.fallbackProjectName);
    return {
      fileName,
      content: cleaned.content,
      mimeType,
      swappedFrom: targetClean,
      swappedTo: `${repName}@${repVersion}`,
      replacementLicense: replacement.license,
      removedNames: removals.map((r) => r.displayName),
      keptCount: cleaned.keptCount,
    };
  }
}

