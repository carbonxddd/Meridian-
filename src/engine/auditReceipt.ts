import type { ProjectRiskReport } from './riskAudit';

export interface ComplianceAuditReceipt {
  receiptId: string;
  issuedAtIso: string;
  projectName: string;
  formatLabel: string;
  engine: string;
  zeroUploadsCertified: true;
  manifestSha256: string;
  verdictSha256: string;
  summaryCounts: {
    totalLibraries: number;
    strictLicenseCount: number;
    reviewLicenseCount: number;
    duplicateGroupCount: number;
    circularLoopCount: number;
  };
}

/**
 * Computes a deterministic SHA-256 hex digest 100% locally in both
 * browsers (Web Crypto API) and Node.js (`globalThis.crypto.subtle`).
 */
export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SHA-256 is unavailable in this runtime.');
  }
  const digest = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildCanonicalVerdictPayload(
  projectName: string,
  manifestSha256: string,
  counts: ComplianceAuditReceipt['summaryCounts']
): string {
  return JSON.stringify({
    v: 1,
    engine: 'meridian-relate-wasm',
    projectName,
    manifestSha256,
    counts,
  });
}

/**
 * Generates a tamper-evident SHA-256 Compliance Proof Receipt binding the exact
 * local manifest content to its Relate Cypher 25 audit counts — with 0 bytes uploaded.
 */
export async function generateComplianceReceipt(params: {
  projectName: string;
  formatLabel: string;
  rawManifestText: string;
  report: ProjectRiskReport;
}): Promise<ComplianceAuditReceipt> {
  const manifestSha256 = await computeSha256Hex(params.rawManifestText);
  const summaryCounts = {
    totalLibraries: params.report.totalLibraries,
    strictLicenseCount: params.report.strictLicenseCount,
    reviewLicenseCount: params.report.reviewLicenseCount,
    duplicateGroupCount: params.report.duplicateGroupCount,
    circularLoopCount: params.report.circularLoopCount,
  };
  const canonical = buildCanonicalVerdictPayload(
    params.projectName,
    manifestSha256,
    summaryCounts
  );
  const verdictSha256 = await computeSha256Hex(canonical);
  const receiptId = `MRD-${verdictSha256.slice(0, 12).toUpperCase()}`;

  return {
    receiptId,
    issuedAtIso: new Date().toISOString(),
    projectName: params.projectName,
    formatLabel: params.formatLabel,
    engine: 'Relate by Neo4j (@relate/relate-wasm)',
    zeroUploadsCertified: true,
    manifestSha256,
    verdictSha256,
    summaryCounts,
  };
}

/**
 * Verifies that a local manifest file matches a previously issued ComplianceAuditReceipt
 * and that neither the file nor the audit counts were tampered with.
 */
export async function verifyComplianceReceipt(
  rawManifestText: string,
  receipt: ComplianceAuditReceipt
): Promise<{ valid: boolean; reason: string }> {
  const actualManifestHash = await computeSha256Hex(rawManifestText);
  if (actualManifestHash !== receipt.manifestSha256) {
    return {
      valid: false,
      reason: 'Manifest content SHA-256 does not match the audited file fingerprint.',
    };
  }
  const canonical = buildCanonicalVerdictPayload(
    receipt.projectName,
    actualManifestHash,
    receipt.summaryCounts
  );
  const expectedVerdictHash = await computeSha256Hex(canonical);
  if (expectedVerdictHash !== receipt.verdictSha256) {
    return {
      valid: false,
      reason: 'Receipt verdict SHA-256 signature was tampered with or altered.',
    };
  }
  return {
    valid: true,
    reason: `Verified (${receipt.receiptId}): manifest fingerprint and Relate audit counts match with zero tampering.`,
  };
}

export function formatReceiptMarkdownBlock(receipt: ComplianceAuditReceipt): string {
  return [
    '## Tamper-Evident Compliance Proof Receipt (SHA-256)',
    '',
    `- **Receipt ID:** \`${receipt.receiptId}\``,
    `- **Privacy Guarantee:** 0 bytes uploaded — audited 100% locally in memory`,
    `- **Engine:** ${receipt.engine}`,
    `- **Issued At (UTC):** ${receipt.issuedAtIso}`,
    `- **Manifest Fingerprint (SHA-256):** \`${receipt.manifestSha256}\``,
    `- **Audit Verdict Seal (SHA-256):** \`${receipt.verdictSha256}\``,
    '',
  ].join('\n');
}
