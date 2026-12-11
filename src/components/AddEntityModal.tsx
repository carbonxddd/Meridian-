import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { classifyLicense, getRiskLabel } from '../engine/dependencyParser';
import type { GraphNode } from '../engine/types';

interface AddEntityModalProps {
  open: boolean;
  existingNodes: GraphNode[];
  preselectedConnectNodeId?: number | null;
  inTransaction: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    label: string;
    name: string;
    baseName: string;
    version: string;
    license: string;
    licenseRisk: 'safe' | 'review' | 'strict' | 'unknown';
    licenseExplanation: string;
    isRoot: boolean;
    connectFromNodeId?: number | null;
  }) => void;
}

const LICENSE_CHOICES = [
  { value: 'MIT', label: 'MIT — Open and safe for commercial apps' },
  { value: 'Apache-2.0', label: 'Apache 2.0 — Open with patent protection' },
  { value: 'ISC', label: 'ISC — Simple open commercial-safe license' },
  { value: 'BSD-3-Clause', label: 'BSD 3-Clause — Open with attribution' },
  { value: 'LGPL-3.0', label: 'LGPL 3.0 — Review before bundling' },
  { value: 'MPL-2.0', label: 'MPL 2.0 — Share changes to this library' },
  { value: 'GPL-3.0', label: 'GPL 3.0 — Strict share-alike license' },
  { value: 'AGPL-3.0', label: 'AGPL 3.0 — Strict network share-alike license' },
  { value: 'UNLICENSED', label: 'Private or restricted license' },
  { value: '', label: 'Not listed' },
];

export const AddEntityModal: React.FC<AddEntityModalProps> = ({
  open,
  existingNodes,
  preselectedConnectNodeId,
  inTransaction,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [license, setLicense] = useState('MIT');
  const [isRootApp, setIsRootApp] = useState(false);
  const [connectFromId, setConnectFromId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setVersion('1.0.0');
    setLicense('MIT');
    setIsRootApp(existingNodes.length === 0);
    setError(null);
    if (preselectedConnectNodeId != null) {
      setConnectFromId(String(preselectedConnectNodeId));
    } else if (existingNodes.length > 0) {
      const rootNode = existingNodes.find((n) => n.primaryLabel === 'YourApp') ?? existingNodes[0];
      setConnectFromId(String(rootNode.internalId));
    } else {
      setConnectFromId('');
    }
  }, [open, preselectedConnectNodeId, existingNodes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Please enter a name for this library or app.');
      return;
    }

    const cleanVersion = version.trim() || '1.0.0';
    const licInfo = classifyLicense(license || undefined);
    const primaryLabel = getRiskLabel(licInfo.risk, isRootApp);
    const displayName = isRootApp ? cleanName : `${cleanName} ${cleanVersion}`;

    onSubmit({
      label: primaryLabel,
      name: displayName,
      baseName: cleanName,
      version: cleanVersion,
      license: licInfo.license,
      licenseRisk: licInfo.risk,
      licenseExplanation: licInfo.explanation,
      isRoot: isRootApp,
      connectFromNodeId: !isRootApp && connectFromId ? Number(connectFromId) : null,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-library-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#140C06]/70 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#CBBBA8] dark:border-[#4A3224] bg-[#FBF6EE] dark:bg-[#24170E] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E1D4C2] dark:border-[#3D281D] flex items-center justify-between">
          <div>
            <h2
              id="add-library-modal-title"
              className="font-display text-base font-bold text-[#291C0E] dark:text-[#F4E6D2]"
            >
              Add a Library to Your Map
            </h2>
            <p className="text-xs text-[#6E5A4C] dark:text-[#BEB5A9] mt-0.5">
              {inTransaction
                ? 'Added inside Safe Test mode — you can keep or undo this change.'
                : 'Stored privately inside your browser.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add library dialog"
            className="p-1.5 rounded-lg text-[#6E5A4C] hover:text-[#291C0E] dark:hover:text-[#F4E6D2] hover:bg-[#E1D4C2]/60 dark:hover:bg-[#332116] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label
                htmlFor="library-name-input"
                className="block text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] mb-1.5"
              >
                Library or App Name
              </label>
              <input
                id="library-name-input"
                type="text"
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Payment Helper, PDF Builder"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/45 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] placeholder:text-[#8F7D6E] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/50 focus:border-[#6E473B]"
              />
            </div>

            <div>
              <label
                htmlFor="library-version-input"
                className="block text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] mb-1.5"
              >
                Version
              </label>
              <input
                id="library-version-input"
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/45 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] placeholder:text-[#8F7D6E] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/50 focus:border-[#6E473B]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="library-license-select"
              className="block text-xs font-semibold text-[#291C0E] dark:text-[#F4E6D2] mb-1.5"
            >
              License Type
            </label>
            <select
              id="library-license-select"
              value={license}
              onChange={(e) => setLicense(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/45 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/50"
            >
              {LICENSE_CHOICES.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#4A3628] dark:text-[#E1D4C2] cursor-pointer">
            <input
              type="checkbox"
              checked={isRootApp}
              onChange={(e) => setIsRootApp(e.target.checked)}
              className="rounded border-[#A78D78] accent-[#6E473B]"
            />
            <span>Mark this as my main application</span>
          </label>

          {!isRootApp && existingNodes.length > 0 && (
            <div className="pt-3 border-t border-[#E1D4C2] dark:border-[#3D281D] space-y-1.5">
              <label
                htmlFor="connect-from-select"
                className="block text-xs font-semibold text-[#4A3628] dark:text-[#E1D4C2]"
              >
                Which part of your project uses this library?
              </label>
              <select
                id="connect-from-select"
                value={connectFromId}
                onChange={(e) => setConnectFromId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBBBA8] dark:border-[#5C3E2E] bg-[#F4E6D2]/45 dark:bg-[#160E07] text-[#291C0E] dark:text-[#F4E6D2] focus:outline-none focus:ring-2 focus:ring-[#A78D78]/50"
              >
                <option value="">Leave unconnected for now</option>
                {existingNodes.map((n) => (
                  <option key={n.internalId} value={n.internalId}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#4A3628] dark:text-[#E1D4C2] hover:bg-[#E1D4C2]/60 dark:hover:bg-[#332116] rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#F4E6D2] meridian-gradient-primary hover:opacity-95 rounded-lg transition-opacity shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add to Map
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
