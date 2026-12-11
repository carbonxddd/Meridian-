import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSearch,
  FlaskConical,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { ComplianceAuditReceipt } from '../engine/auditReceipt';
import type { ProjectRiskReport } from '../engine/riskAudit';
import type { RelateQueryResult } from '../engine/types';

interface NotesAskViewProps {
  libraryCount: number;
  edgeCount: number;
  inTransaction: boolean;
  riskReport: ProjectRiskReport;
  complianceReceipt: ComplianceAuditReceipt | null;
  sourceFileName: string | null;
  onImportProjectFile: (rawText: string, fileName: string) => { error: string | null };
  onLoadRealisticSample: () => void;
  onDownloadAuditReport: () => void;
  onExportCleanFile: () => void;
  onAskGraphQuestion: (
    question: string
  ) => Promise<{
    cypher: string;
    answer: string;
    result: RelateQueryResult | null;
    matchedCount?: number;
    error?: string;
  }>;
  onOpenStudio: () => void;
  onOpenAddLibrary: () => void;
}

const SAMPLE_QUESTIONS = [
  'Any risky licenses?',
  'Biggest weak spot?',
  'Any circular loops?',
];

export const NotesAskView: React.FC<NotesAskViewProps> = ({
  libraryCount,
  edgeCount,
  inTransaction,
  riskReport,
  complianceReceipt,
  sourceFileName,
  onImportProjectFile,
  onLoadRealisticSample,
  onDownloadAuditReport,
  onExportCleanFile,
  onAskGraphQuestion,
  onOpenStudio,
  onOpenAddLibrary,
}) => {
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [showQueryDetails, setShowQueryDetails] = useState(false);
  const [askOutput, setAskOutput] = useState<{
    cypher: string;
    answer: string;
    matchedCount: number;
    error?: string;
  } | null>(null);

  const processDroppedOrPickedFile = async (file: File) => {
    setImportFeedback(null);
    const text = await file.text();
    const res = onImportProjectFile(text, file.name);
    if (res.error) {
      setImportFeedback({ ok: false, message: res.error });
    } else {
      setImportFeedback({
        ok: true,
        message: `Loaded "${file.name}" privately in your browser.`,
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processDroppedOrPickedFile(file);
    e.target.value = '';
  };

  const handleDropFile = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processDroppedOrPickedFile(file);
    }
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pastedText.trim()) return;
    setImportFeedback(null);
    const res = onImportProjectFile(pastedText, 'pasted-project.txt');
    if (res.error) {
      setImportFeedback({ ok: false, message: res.error });
    } else {
      setImportFeedback({
        ok: true,
        message: 'Project scanned locally. Explore the map or ask a question on the right.',
      });
      setPastedText('');
    }
  };

  const submitQuestion = async (rawQuestion: string) => {
    const clean = rawQuestion.trim();
    if (!clean || isAsking) return;
    setQuestion(clean);
    setIsAsking(true);
    setAskOutput(null);
    setShowQueryDetails(false);
    try {
      const res = await onAskGraphQuestion(clean);
      setAskOutput({
        cypher: res.cypher,
        answer: res.answer,
        matchedCount: res.matchedCount ?? res.result?.matchedNodeIds.length ?? 0,
        error: res.error,
      });
    } finally {
      setIsAsking(false);
    }
  };

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Clean Summary Header */}
      <div className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold text-[#291C0E] dark:text-[#F4E6D2]">
            Project Health &amp; Questions
          </h1>
          <p className="text-xs sm:text-sm text-[#6E5A4C] dark:text-[#BEB5A9] mt-0.5">
            {libraryCount > 0 ? (
              <>
                <strong className="text-[#291C0E] dark:text-[#F4E6D2] tabular-nums">
                  {libraryCount} {libraryCount === 1 ? 'library' : 'libraries'}
                </strong>{' '}
                and{' '}
                <strong className="text-[#291C0E] dark:text-[#F4E6D2] tabular-nums">
                  {edgeCount} {edgeCount === 1 ? 'connection' : 'connections'}
                </strong>{' '}
                — {riskReport.plainEnglishHeadline.toLowerCase()}.
              </>
            ) : (
              'Load a project file or paste a library list to check for hidden risks.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {libraryCount > 0 && (
            <>
              <button
                type="button"
                onClick={onExportCleanFile}
                title={
                  sourceFileName
                    ? `Download a clean copy of ${sourceFileName} with license risks removed`
                    : 'Download a clean copy of your project file with license risks removed'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 transition-opacity whitespace-nowrap shadow-sm"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Export Clean File
              </button>
              <button
                type="button"
                onClick={onDownloadAuditReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download Report
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onOpenStudio}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors whitespace-nowrap"
          >
            Open Map
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tamper-Evident Offline SHA-256 Compliance Proof Receipt */}
      {libraryCount > 0 && complianceReceipt && (
        <div
          data-testid="compliance-receipt-card"
          className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE]/95 dark:bg-[#24170E] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4A3628] dark:text-[#E1D4C2]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#291C0E] dark:text-[#F4E6D2]">
              <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              SHA-256 Compliance Proof Receipt
            </span>
            <span aria-hidden="true" className="text-[#A78D78]">·</span>
            <span className="font-mono text-[11px] font-semibold text-[#291C0E] dark:text-[#F4E6D2] tabular-nums">
              {complianceReceipt.receiptId}
            </span>
            <span aria-hidden="true" className="text-[#A78D78]">·</span>
            <span className="font-mono text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9] tabular-nums">
              Seal {complianceReceipt.verdictSha256.slice(0, 18)}…
            </span>
            <span aria-hidden="true" className="text-[#A78D78]">·</span>
            <span className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
              Relate by Neo4j · 0 bytes uploaded
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(JSON.stringify(complianceReceipt, null, 2)).catch(() => {});
              setCopiedReceipt(true);
              setTimeout(() => setCopiedReceipt(false), 1800);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] shrink-0"
          >
            {copiedReceipt ? (
              <>
                <Check className="w-3 h-3" aria-hidden="true" />
                Copied JSON
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                Copy Receipt
              </>
            )}
          </button>
        </div>
      )}

      {/* Unified 4-Column Health Scorecard Strip */}
      {libraryCount > 0 && (
        <div className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#E1D4C2] dark:divide-[#3D281D]">
          <div className="p-4 sm:px-5">
            <div className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">Risky Licenses</div>
            <div
              className={`mt-1 font-display text-2xl font-bold tabular-nums ${
                riskReport.strictLicenseCount > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {riskReport.strictLicenseCount}
            </div>
          </div>
          <div className="p-4 sm:px-5">
            <div className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">Needs Review</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#291C0E] dark:text-[#F4E6D2] tabular-nums">
              {riskReport.reviewLicenseCount}
            </div>
          </div>
          <div className="p-4 sm:px-5">
            <div className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">Duplicates</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#291C0E] dark:text-[#F4E6D2] tabular-nums">
              {riskReport.duplicateGroupCount}
            </div>
          </div>
          <div className="p-4 sm:px-5">
            <div className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">Top Weak Spot</div>
            <div className="mt-1 font-display text-sm font-bold text-[#291C0E] dark:text-[#F4E6D2] truncate">
              {riskReport.topBlastRadiusName
                ? `${riskReport.topBlastRadiusName} (${riskReport.topBlastRadiusCount})`
                : 'Balanced'}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: Load or Paste (also accepts direct drag-and-drop!) */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDropFile}
          className={`studio-surface rounded-2xl border p-5 flex flex-col gap-4 transition-colors ${
            isDraggingFile
              ? 'border-[#6E473B] dark:border-[#E1D4C2] bg-[#F4E6D2] dark:bg-[#2F1E14]'
              : 'border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl meridian-gradient-primary text-[#F4E6D2] flex items-center justify-center shrink-0">
                <FileSearch className="w-4 h-4" aria-hidden="true" />
              </span>
              <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2]">
                Load or Paste
              </h2>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,.lock,.yaml,.yml"
              onChange={handleFileChange}
              aria-label="Choose a project file"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors shrink-0 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Choose File
            </button>
          </div>

          <form onSubmit={handlePasteSubmit} className="space-y-3 flex-1 flex flex-col">
            <label htmlFor="project-paste-textarea" className="sr-only">
              Paste a project file or library list
            </label>
            <textarea
              id="project-paste-textarea"
              rows={5}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste a project file or simple chains, for example:&#10;My App -> Checkout -> Receipt Builder (MIT)&#10;My App -> Exporter -> Video Engine (GPL-3.0)"
              className="w-full flex-1 min-h-[132px] p-3.5 text-sm rounded-xl border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/40 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] placeholder:text-[#8F7D6E] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/50 focus:border-[#6E473B] resize-y"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#6E473B] dark:text-[#E1D4C2]" aria-hidden="true" />
                {inTransaction ? 'Safe Test mode is active.' : '0 bytes uploaded — stays in your browser.'}
              </span>
              <button
                type="submit"
                disabled={!pastedText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 disabled:opacity-45 transition-opacity shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Scan Text
              </button>
            </div>
          </form>

          {importFeedback && (
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                !importFeedback.ok
                  ? 'border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                  : 'border-[#CBBBA8] dark:border-[#4A3224] bg-[#F4E6D2]/55 dark:bg-[#1A1008] text-[#291C0E] dark:text-[#F4E6D2]'
              }`}
            >
              <p className="leading-relaxed">{importFeedback.message}</p>
              {importFeedback.ok && (
                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="inline-flex items-center gap-1 font-semibold text-[#6E473B] dark:text-[#F4E6D2] hover:underline"
                >
                  Open Map
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </section>

        {/* Right: Ask a Question */}
        <section className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl meridian-gradient-primary text-[#F4E6D2] flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </span>
            <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2]">
              Ask a Question
            </h2>
          </div>

          {libraryCount === 0 ? (
            <div className="flex-1 rounded-xl border border-dashed border-[#CBBBA8] dark:border-[#4A3224] bg-[#F4E6D2]/30 dark:bg-[#160E07]/60 p-6 flex flex-col items-center justify-center text-center gap-3">
              <p className="text-sm font-medium text-[#291C0E] dark:text-[#F4E6D2]">
                Load a project first
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onLoadRealisticSample}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95"
                >
                  <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                  Try Sample Storefront
                </button>
                <button
                  type="button"
                  onClick={onOpenAddLibrary}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] bg-[#E1D4C2]/65 dark:bg-[#332116] hover:bg-[#E1D4C2] border border-[#CBBBA8] dark:border-[#5C3E2E]"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Manually
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <form onSubmit={handleAskSubmit} className="flex items-center gap-2">
                <label htmlFor="ask-project-input" className="sr-only">
                  Ask a question about your project
                </label>
                <input
                  id="ask-project-input"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about licenses, loops, or weak spots…"
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/40 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] placeholder:text-[#8F7D6E] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/50 focus:border-[#6E473B]"
                />
                <button
                  type="submit"
                  disabled={!question.trim() || isAsking}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 disabled:opacity-45 transition-opacity shrink-0"
                >
                  {isAsking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Ask
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_QUESTIONS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => submitQuestion(sample)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-[#4A3628] dark:text-[#E1D4C2] bg-[#E1D4C2]/55 dark:bg-[#332116] hover:bg-[#E1D4C2] dark:hover:bg-[#442C1E] border border-[#CBBBA8] dark:border-[#5C3E2E] transition-colors text-left"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          )}

          {askOutput && (
            <div className="rounded-xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#F4E6D2]/45 dark:bg-[#1A1008] p-4 space-y-3 text-xs">
              {askOutput.error ? (
                <p className="text-rose-700 dark:text-rose-300">{askOutput.error}</p>
              ) : (
                <>
                  <p className="text-sm text-[#291C0E] dark:text-[#F4E6D2] leading-relaxed">
                    {askOutput.answer}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {askOutput.matchedCount > 0 ? (
                      <button
                        type="button"
                        onClick={onOpenStudio}
                        className="inline-flex items-center gap-1 font-semibold text-[#6E473B] dark:text-[#F4E6D2] hover:underline"
                      >
                        Show {askOutput.matchedCount} items on map
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    ) : (
                      <span />
                    )}

                    {askOutput.cypher && (
                      <button
                        type="button"
                        onClick={() => setShowQueryDetails((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E5A4C] dark:text-[#BEB5A9] hover:text-[#291C0E] dark:hover:text-[#F4E6D2]"
                      >
                        {showQueryDetails ? (
                          <>
                            Hide database check
                            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            Show how Meridian checked this
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {showQueryDetails && askOutput.cypher && (
                    <div className="rounded-lg bg-[#291C0E] text-[#F4E6D2] p-3 font-mono text-[11px] overflow-x-auto">
                      {askOutput.cypher}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Scrollable Full Audit Findings Table */}
      <section
        aria-label="Full audit findings breakdown"
        className="studio-surface rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2]">
            Audit Findings Breakdown ({riskReport.findings.length})
          </h2>
          {libraryCount > 0 && (
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E473B] dark:text-[#F4E6D2] hover:underline whitespace-nowrap"
            >
              Inspect on Map
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {riskReport.findings.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#6E5A4C] dark:text-[#BEB5A9]">
            {libraryCount === 0
              ? 'Load a lockfile or try the Sample Storefront to populate the full audit table.'
              : 'All clear — zero strict licenses, duplicates, or circular loops detected.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E1D4C2] dark:border-[#3D281D] text-[#6E5A4C] dark:text-[#BEB5A9]">
                  <th className="py-2 pr-4 font-semibold">Severity</th>
                  <th className="py-2 pr-4 font-semibold">Finding</th>
                  <th className="py-2 pr-4 font-semibold">Path / Target</th>
                  <th className="py-2 font-semibold text-right">Cut Point</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE0D0] dark:divide-[#382419]">
                {riskReport.findings.map((finding) => (
                  <tr key={finding.id}>
                    <td className="py-2.5 pr-4 whitespace-nowrap font-semibold">
                      <span
                        className={
                          finding.severity === 'high'
                            ? 'text-rose-700 dark:text-rose-400'
                            : finding.severity === 'medium'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-[#6E5A4C] dark:text-[#BEB5A9]'
                        }
                      >
                        {finding.severity === 'high'
                          ? 'High'
                          : finding.severity === 'medium'
                            ? 'Medium'
                            : 'Info'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[#291C0E] dark:text-[#F4E6D2]">
                      {finding.title}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-[#6E5A4C] dark:text-[#BEB5A9]">
                      {finding.pathNames.length > 1
                        ? finding.pathNames.join(' → ')
                        : finding.targetName}
                    </td>
                    <td className="py-2.5 text-right font-mono text-[11px] text-[#291C0E] dark:text-[#F4E6D2] whitespace-nowrap">
                      {finding.recommendedCutPoint?.name ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

