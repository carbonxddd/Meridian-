import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleMcpRequest } from '../../mcp/meridian-mcp';
import {
  RELEASE_DIFF_SAMPLE_AFTER,
  RELEASE_DIFF_SAMPLE_BEFORE,
} from './releaseDiff';

function parseToolText(resp: { result?: unknown }) {
  const res = resp.result as { content?: Array<{ text?: string }> };
  assert.ok(res?.content?.[0]?.text, 'Expected JSON text payload from MCP tool');
  return JSON.parse(res.content[0].text);
}

test('MCP protocol: initialize and tools/list expose all 8 Relate tools cleanly', async () => {
  const initResp = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
  });
  assert.ok(initResp && !initResp.error);
  const initRes = initResp.result as { serverInfo?: { name?: string } };
  assert.equal(initRes.serverInfo?.name, 'meridian-relate-mcp');

  const listResp = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
  });
  assert.ok(listResp && !listResp.error);
  const tools = (listResp.result as { tools: Array<{ name: string }> }).tools;
  assert.equal(tools.length, 8);
  assert.deepEqual(
    tools.map((t) => t.name),
    [
      'scan_project_manifest',
      'pre_install_license_gate',
      'prove_compliant_swap',
      'simulate_cut_point',
      'export_clean_manifest',
      'diff_manifest_releases',
      'verify_compliance_receipt',
      'query_relate_cypher',
    ]
  );
});

test('MCP tools: all 8 Relate tools work end-to-end including .rl persistence, Vector+ACID swap, auto-swap export, release diff, receipt verification, and direct .rl Cypher', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-mcp-test-'));
  const persistRlPath = path.join(tmpDir, 'audit-history.rl');

  try {
    // 1. Scan bundled sample-test-project-lock.json + persist AuditSnapshot into a native .rl file
    const scanResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'scan_project_manifest',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          persistDbPath: persistRlPath,
        },
      },
    });
    assert.ok(scanResp && !scanResp.error);
    const scan = parseToolText(scanResp);
    assert.equal(scan.counts.strictLicenses, 1);
    assert.equal(scan.counts.circularLoops, 1);
    assert.ok(scan.complianceReceipt?.receiptId?.startsWith('MRD-'));
    assert.equal(scan.complianceReceipt?.zeroUploadsCertified, true);
    assert.ok(scan.persistedStore?.snapshotId, 'Expected persistedStore snapshotId');
    assert.equal(fs.existsSync(persistRlPath), true, 'Expected native .rl database file on disk');

    // 2. Verify cryptographic SHA-256 receipt offline via MCP
    const verifyResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 101,
      method: 'tools/call',
      params: {
        name: 'verify_compliance_receipt',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          receipt: scan.complianceReceipt,
        },
      },
    });
    assert.ok(verifyResp && !verifyResp.error);
    const verified = parseToolText(verifyResp);
    assert.equal(verified.valid, true);
    assert.ok(String(verified.reason).includes('Verified'));

    // 3. Pre-Install Gate: MIT wrapper hiding transitive AGPL-3.0 must BLOCK and rollback cleanly
    const blockResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'pre_install_license_gate',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          packageName: 'smart-report-exporter',
          version: '1.2.0',
          license: 'MIT',
          transitiveDeps: [
            { name: 'hidden-agpl-engine', version: '0.4.0', license: 'AGPL-3.0-only' },
          ],
        },
      },
    });
    assert.ok(blockResp && !blockResp.error);
    const blockData = parseToolText(blockResp);
    assert.equal(blockData.verdict, 'BLOCK');
    assert.equal(blockData.rolledBackCleanly, true);
    assert.equal(blockData.nodesBefore, blockData.nodesAfterRollback);
    assert.ok(blockData.proofChain.some((s: string) => s.includes('hidden-agpl-engine')));

    // 4. Pre-Install Gate: Clean MIT library must ALLOW and rollback cleanly
    const allowResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: {
        name: 'pre_install_license_gate',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          packageName: 'zod',
          version: '3.23.8',
          license: 'MIT',
        },
      },
    });
    assert.ok(allowResp && !allowResp.error);
    const allowData = parseToolText(allowResp);
    assert.equal(allowData.verdict, 'ALLOW');
    assert.equal(allowData.rolledBackCleanly, true);
    assert.equal(allowData.nodesBefore, allowData.nodesAfterRollback);

    // 5. Prove Compliant Swap via Relate VECTOR INDEX + ACID counterfactual rewrite
    const swapProofResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 125,
      method: 'tools/call',
      params: {
        name: 'prove_compliant_swap',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          targetLibrary: 'document-layout',
          riskContextNames: ['legacy-pdf-core'],
        },
      },
    });
    assert.ok(swapProofResp && !swapProofResp.error);
    const swapProof = parseToolText(swapProofResp);
    assert.equal(swapProof.provenSafe, true);
    assert.equal(swapProof.strictBefore, 1);
    assert.equal(swapProof.strictAfter, 0);
    assert.equal(swapProof.rolledBackCleanly, true);
    assert.ok(swapProof.chosenAlternative?.name);

    // 6. Simulate Cut-Point Removal via ACID rollback
    const cutResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: {
        name: 'simulate_cut_point',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          targetLibrary: 'document-layout',
        },
      },
    });
    assert.ok(cutResp && !cutResp.error);
    const cutData = parseToolText(cutResp);
    assert.equal(cutData.strictBefore, 1);
    assert.equal(cutData.strictAfter, 0);
    assert.equal(cutData.rolledBackCleanly, true);

    // 7. Export Clean Manifest draft (strip mode + auto-swap mode)
    const exportResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: {
        name: 'export_clean_manifest',
        arguments: { manifestPath: 'sample-test-project-lock.json' },
      },
    });
    assert.ok(exportResp && !exportResp.error);
    const exportData = parseToolText(exportResp);
    assert.equal(exportData.mode, 'clean-strip');
    assert.equal(exportData.fileName, 'sample-test-project-lock-clean.json');
    assert.ok(!exportData.content.includes('legacy-pdf-core'));

    const swapExportResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 141,
      method: 'tools/call',
      params: {
        name: 'export_clean_manifest',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          swapTarget: 'document-layout',
          swapReplacement: {
            name: swapProof.chosenAlternative.name,
            version: swapProof.chosenAlternative.version,
            license: swapProof.chosenAlternative.license,
          },
        },
      },
    });
    assert.ok(swapExportResp && !swapExportResp.error);
    const swapExportData = parseToolText(swapExportResp);
    assert.equal(swapExportData.mode, 'proven-swap');
    assert.ok(swapExportData.content.includes(swapProof.chosenAlternative.name));
    assert.ok(!swapExportData.content.includes('legacy-pdf-core'));

    // 8. Release-to-Release Time-Travel Dependency Diff
    const diffResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 145,
      method: 'tools/call',
      params: {
        name: 'diff_manifest_releases',
        arguments: {
          beforeContent: RELEASE_DIFF_SAMPLE_BEFORE,
          beforeFileName: 'northstar-v1.0-lock.json',
          afterContent: RELEASE_DIFF_SAMPLE_AFTER,
          afterFileName: 'northstar-v1.1-pr-lock.json',
        },
      },
    });
    assert.ok(diffResp && !diffResp.error);
    const diffData = parseToolText(diffResp);
    assert.equal(diffData.verdict, 'REGRESSION');
    assert.equal(diffData.newStrictTraps.length, 1);
    assert.ok(String(diffData.newStrictTraps[0].targetName).includes('legacy-pdf-core'));
    assert.ok(diffData.newCircularLoops.length >= 1);

    // 9. Read-only Cypher query against committed native .rl store AND loaded manifest
    const rlQueryResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 150,
      method: 'tools/call',
      params: {
        name: 'query_relate_cypher',
        arguments: {
          dbPath: 'data/northstar_storefront.rl',
          cypher:
            'MATCH p = SHORTEST 1 (root:YourApp)-[:DEPENDS_ON*1..6]->(risky:Library) WHERE risky.licenseRisk = "strict" RETURN risky.baseName AS name, length(p) AS depth',
        },
      },
    });
    assert.ok(rlQueryResp && !rlQueryResp.error);
    const rlQueryData = parseToolText(rlQueryResp);
    assert.equal(rlQueryData.rowCount, 1);
    assert.equal(rlQueryData.rows[0].name, 'legacy-pdf-core');
    assert.equal(rlQueryData.rows[0].depth, 4);

    // Also query the persisted AuditSnapshot inside our temporary .rl file
    const persistedQueryResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 151,
      method: 'tools/call',
      params: {
        name: 'query_relate_cypher',
        arguments: {
          dbPath: persistRlPath,
          cypher: 'MATCH (s:AuditSnapshot) RETURN s.receiptId AS receiptId, s.strictLicenseCount AS strictLicenseCount',
        },
      },
    });
    assert.ok(persistedQueryResp && !persistedQueryResp.error);
    const persistedQuery = parseToolText(persistedQueryResp);
    assert.equal(persistedQuery.rowCount, 1);
    assert.equal(persistedQuery.rows[0].receiptId, scan.complianceReceipt.receiptId);
    assert.equal(persistedQuery.rows[0].strictLicenseCount, 1);

    // Read-only Cypher against loaded manifest works; mutating Cypher is blocked
    const cypherResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: {
        name: 'query_relate_cypher',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          cypher: 'MATCH (n:StrictLicense) RETURN n.baseName AS name, n.license AS license',
        },
      },
    });
    assert.ok(cypherResp && !cypherResp.error);
    const cypherData = parseToolText(cypherResp);
    assert.equal(cypherData.rowCount, 1);
    assert.equal(cypherData.rows[0].name, 'legacy-pdf-core');

    const writeAttempt = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: {
        name: 'query_relate_cypher',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          cypher: 'CREATE (x:StrictLicense {name: "evil"}) RETURN x',
        },
      },
    });
    assert.ok(writeAttempt && writeAttempt.error, 'Mutating query must be rejected in readOnly MCP query tool');

    // 10. Zero-Leak Redaction Mode + direct-to-disk outputPath (0 raw manifest bytes returned to cloud agent)
    const zeroLeakScan = parseToolText(
      (await handleMcpRequest({
        jsonrpc: '2.0',
        id: 17,
        method: 'tools/call',
        params: {
          name: 'scan_project_manifest',
          arguments: {
            manifestPath: 'sample-test-project-lock.json',
            zeroLeak: true,
          },
        },
      }))!
    );
    assert.equal(zeroLeakScan.zeroLeakMode, true);
    assert.equal(zeroLeakScan.projectName, '[REDACTED-APP]');
    assert.equal(zeroLeakScan.counts.strictLicenses, 1);

    const diskOutPath = path.join(tmpDir, 'zero-leak-clean.json');
    const diskExport = parseToolText(
      (await handleMcpRequest({
        jsonrpc: '2.0',
        id: 18,
        method: 'tools/call',
        params: {
          name: 'export_clean_manifest',
          arguments: {
            manifestPath: 'sample-test-project-lock.json',
            outputPath: diskOutPath,
            zeroLeak: true,
          },
        },
      }))!
    );
    assert.equal(diskExport.contentOmittedForPrivacy, true);
    assert.equal(diskExport.content, undefined);
    assert.equal(diskExport.writtenPath, diskOutPath);
    assert.equal(fs.existsSync(diskOutPath), true);

    // 11. Zero-Leak Redaction on pre_install_license_gate must scrub private @acme/* names while preserving risky license target
    const privatePkg = JSON.stringify({
      name: '@acme/secret-billing',
      version: '1.0.0',
      dependencies: { '@acme/secret-helper': '1.0.0' },
    });
    const gateRedacted = parseToolText(
      (await handleMcpRequest({
        jsonrpc: '2.0',
        id: 19,
        method: 'tools/call',
        params: {
          name: 'pre_install_license_gate',
          arguments: {
            manifestContent: privatePkg,
            fileName: 'package.json',
            packageName: '@acme/secret-exporter',
            version: '1.0.0',
            license: 'MIT',
            transitiveDeps: [{ name: 'hidden-agpl-core', version: '2.0.0', license: 'AGPL-3.0-only' }],
            zeroLeak: true,
          },
        },
      }))!
    );
    const gateRedactedStr = JSON.stringify(gateRedacted);
    assert.equal(gateRedacted.verdict, 'BLOCK');
    assert.equal(gateRedacted.zeroLeakMode, true);
    assert.ok(!gateRedactedStr.includes('@acme/secret-billing'), 'Private root package must be redacted in zeroLeak gate output');
    assert.ok(!gateRedactedStr.includes('@acme/secret-exporter'), 'Private candidate package must be redacted in zeroLeak gate output');
    assert.ok(gateRedactedStr.includes('hidden-agpl-core'), 'Risky AGPL dependency name must remain visible for legal triage');

    // 12. Security containment: export_clean_manifest must block path traversal outside workspace / tmpdir
    const traversalResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: {
        name: 'export_clean_manifest',
        arguments: {
          manifestPath: 'sample-test-project-lock.json',
          outputPath: '/etc/pwn-meridian.json',
        },
      },
    });
    assert.ok(traversalResp && traversalResp.error, 'Path traversal outside workspace/tmpdir must be blocked');
    assert.ok(
      String(traversalResp.error?.message).includes('Security block'),
      `Expected Security block message, got: ${traversalResp.error?.message}`
    );

    // 13. Multi-run .rl AuditSnapshot history persistence (3 consecutive scans into same .rl store)
    for (let runIdx = 0; runIdx < 2; runIdx++) {
      const r = await handleMcpRequest({
        jsonrpc: '2.0',
        id: 21 + runIdx,
        method: 'tools/call',
        params: {
          name: 'scan_project_manifest',
          arguments: {
            manifestPath: 'sample-test-project-lock.json',
            persistDbPath: persistRlPath,
          },
        },
      });
      assert.ok(r && !r.error);
    }
    const historyCountResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 25,
      method: 'tools/call',
      params: {
        name: 'query_relate_cypher',
        arguments: {
          dbPath: persistRlPath,
          cypher: 'MATCH (s:AuditSnapshot) RETURN count(s) AS snapshotCount',
        },
      },
    });
    assert.ok(historyCountResp && !historyCountResp.error);
    const historyCount = parseToolText(historyCountResp);
    assert.equal(Number(historyCount.rows[0]?.snapshotCount), 3, 'Expected 3 distinct AuditSnapshot nodes across 3 persisted scans');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

