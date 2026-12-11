import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleMcpRequest } from '../../mcp/meridian-mcp';
import {
  generateComplianceReceipt,
  verifyComplianceReceipt,
} from './auditReceipt';
import { loadManifestIntoNodeRelate } from './nodeRelateRuntime';
import { runProjectRiskAudit } from './riskAudit';
import { proveCompliantSwap } from './swapProver';

test('Relate Hybrid Vector Index + ACID Counterfactual Swap Prover proves compliant npm PDF swap and rolls back cleanly', async () => {
  const raw = fs.readFileSync(
    path.resolve(process.cwd(), 'sample-test-project-lock.json'),
    'utf8'
  );
  const ctx = await loadManifestIntoNodeRelate(raw, 'sample-test-project-lock.json');

  const proof = proveCompliantSwap(ctx.executor, {
    targetLibrary: 'document-layout',
    riskContextNames: ['legacy-pdf-core', 'invoice-builder'],
    ecosystem: 'npm',
  });

  assert.equal(proof.vectorIndexCreated, true);
  assert.equal(proof.provenSafe, true);
  assert.equal(proof.strictBefore, 1);
  assert.equal(proof.strictAfter, 0);
  assert.equal(proof.parentsRewired, 1);
  assert.equal(proof.rolledBackCleanly, true);
  assert.equal(proof.nodesBefore, proof.nodesAfterRollback);
  assert.ok(proof.chosenAlternative);
  assert.ok(['pdf-lib', 'pdfkit'].includes(proof.chosenAlternative.name));
  assert.equal(proof.chosenAlternative.license, 'MIT');
  assert.ok(proof.chosenAlternative.matchPercent >= 90);
});

test('Relate Hybrid Vector Index + ACID Swap Prover matches Python mysqlclient -> pymysql (MIT) via MCP prove_compliant_swap', async () => {
  const reqTxt = 'fastapi==0.115.0\nmysqlclient==2.2.4\nrequests==2.32.3\n';
  const resp = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 99,
    method: 'tools/call',
    params: {
      name: 'prove_compliant_swap',
      arguments: {
        manifestContent: reqTxt,
        fileName: 'requirements.txt',
        targetLibrary: 'mysqlclient',
        riskContextNames: ['mysql', 'database'],
      },
    },
  });
  assert.ok(resp && !resp.error);
  const payload = JSON.parse(
    ((resp.result as { content: Array<{ text: string }> }).content[0].text)
  );
  assert.equal(payload.vectorIndexCreated, true);
  assert.equal(payload.provenSafe, true);
  assert.equal(payload.strictBefore, 1);
  assert.equal(payload.strictAfter, 0);
  assert.equal(payload.rolledBackCleanly, true);
  assert.equal(payload.chosenAlternative.name, 'pymysql');
  assert.equal(payload.chosenAlternative.license, 'MIT');
});

test('Offline SHA-256 Compliance Proof Receipt verifies intact manifests and catches 1-byte tampering', async () => {
  const raw = fs.readFileSync(
    path.resolve(process.cwd(), 'sample-test-project-lock.json'),
    'utf8'
  );
  const ctx = await loadManifestIntoNodeRelate(raw, 'sample-test-project-lock.json');
  const report = runProjectRiskAudit(ctx.executor);

  const receipt = await generateComplianceReceipt({
    projectName: ctx.parsed.projectName,
    formatLabel: ctx.parsed.formatLabel,
    rawManifestText: raw,
    report,
  });

  assert.ok(receipt.receiptId.startsWith('MRD-'));
  assert.equal(receipt.zeroUploadsCertified, true);
  assert.equal(receipt.manifestSha256.length, 64);
  assert.equal(receipt.verdictSha256.length, 64);

  const intact = await verifyComplianceReceipt(raw, receipt);
  assert.equal(intact.valid, true);

  // Tamper 1 byte of the manifest
  const tamperedFile = await verifyComplianceReceipt(`${raw} `, receipt);
  assert.equal(tamperedFile.valid, false);

  // Tamper the strict count inside the receipt
  const tamperedCounts = await verifyComplianceReceipt(raw, {
    ...receipt,
    summaryCounts: { ...receipt.summaryCounts, strictLicenseCount: 0 },
  });
  assert.equal(tamperedCounts.valid, false);
});
