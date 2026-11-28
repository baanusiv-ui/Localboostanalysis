import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { connectGoogleDriveOAuth, getGoogleDriveAccessToken } from '../../lib/firebase';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

interface BackupManifest {
  id: string;
  createdAt: string;
  schemaVersion: string;
  tier: string;
  storageLocation: string;
  driveFileId: string | null;
  fileName: string;
  sizeBytes: number;
  sha256Ciphertext: string;
  totalRecords: number;
  verified: boolean;
  status: string;
  notes: string;
}

interface DriveBackupFile {
  id: string;
  name: string;
  createdTime: string;
  size: number;
}

interface RestorePreview {
  valid: boolean;
  schemaCompatible: boolean;
  schemaVersion: string;
  backupId: string;
  createdAt: string;
  restaurantName: string;
  sha256PlaintextVerified: boolean;
  sha256CiphertextVerified: boolean;
  totalBackupRecords: number;
  collectionDiffs: Array<{
    collection: string;
    backupCount: number;
    existingCount: number;
    wouldInsert: number;
    wouldUpdate: number;
    wouldKeepUnchanged: number;
  }>;
  warnings: string[];
}

interface RestoreReport {
  restoreId: string;
  status: string;
  mode: string;
  preRestoreCheckpointId: string | null;
  stepsCompleted: string[];
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  deletedCount: number;
  rolledBack: boolean;
  error: string | null;
}

interface TestDataPreview {
  scannedAt: string;
  totalScanned: number;
  genuineCount: number;
  testRecordCount: number;
  candidates: Array<{
    collection: string;
    docId: string;
    reason: string;
    markerField: string;
    markerValue: string;
    summary: string;
  }>;
}

export function MasterBackupRestoreModule({ restaurantId }: { restaurantId: number }) {
  const [manifests, setManifests] = useState<BackupManifest[]>([]);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Backup creation form
  const [passphrase, setPassphrase] = useState('');
  const [uploadToDrive, setUploadToDrive] = useState(true);
  const [backupNotes, setBackupNotes] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);

  // 11-Step Restore Wizard state
  const [restoreSource, setRestoreSource] = useState<'local' | 'drive'>('local');
  const [selectedDriveFileId, setSelectedDriveFileId] = useState('');
  const [uploadedEnvelope, setUploadedEnvelope] = useState<any | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [restoreMode, setRestoreMode] = useState<'merge' | 'full_replace'>('merge');
  const [confirmFullReplace, setConfirmFullReplace] = useState(false);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [restoreEnvelopeVerified, setRestoreEnvelopeVerified] = useState<any | null>(null);
  const [restoreReport, setRestoreReport] = useState<RestoreReport | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);

  // Safe Test-Data Cleanup state
  const [testPreview, setTestPreview] = useState<TestDataPreview | null>(null);
  const [cleanupPassphrase, setCleanupPassphrase] = useState('');
  const [confirmCleanupChecked, setConfirmCleanupChecked] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const driveToken = getGoogleDriveAccessToken();
      const res = await apiRequest<{
        manifests: BackupManifest[];
        driveConnected: boolean;
        driveFiles: DriveBackupFile[];
      }>(`/api/v1/restaurants/${restaurantId}/master/backups`, {
        headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
      });
      setManifests(res.manifests || []);
      setDriveConnected(Boolean(res.driveConnected));
      setDriveFiles(res.driveFiles || []);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Unable to load backup manifests.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleConnectDrive = async () => {
    setFeedback(null);
    try {
      const res = await connectGoogleDriveOAuth();
      setFeedback({
        type: 'ok',
        text: `Google Drive connected (${res.email || 'owner'}). Encrypted archives will upload to "Paanagam Intelligence Backups".`,
      });
      await loadBackups();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text:
          err?.message ||
          'Google Drive popup did not complete. Local AES-256-GCM encrypted download remains available.',
      });
    }
  };

  const handleCreateBackup = async () => {
    if (passphrase.length < 10) {
      setFeedback({
        type: 'err',
        text: 'Enter a recovery passphrase of at least 10 characters. Paanagam Intelligence never stores your passphrase.',
      });
      return;
    }
    setCreatingBackup(true);
    setFeedback(null);
    try {
      const driveToken = uploadToDrive ? getGoogleDriveAccessToken() : null;
      const res = await apiRequest<{ manifest: BackupManifest; envelope: any; prunedCount: number }>(
        `/api/v1/restaurants/${restaurantId}/master/backups/create`,
        {
          method: 'POST',
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
          body: JSON.stringify({
            passphrase,
            tier: 'manual',
            uploadToDrive: Boolean(uploadToDrive && driveToken),
            notes: backupNotes,
          }),
        }
      );

      // Trigger immediate local encrypted file download
      const blob = new Blob([JSON.stringify(res.envelope, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.manifest.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setPassphrase('');
      setBackupNotes('');
      setFeedback({
        type: 'ok',
        text: `Verified AES-256-GCM backup created (${res.manifest.totalRecords} records, SHA-256 verified) and downloaded as ${res.manifest.fileName}${
          res.manifest.driveFileId ? ' + uploaded to Google Drive' : ''
        }.`,
      });
      await loadBackups();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Backup creation failed.' });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleLocalFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setUploadedEnvelope(parsed);
      setUploadedFileName(file.name);
      setRestorePreview(null);
      setRestoreReport(null);
    } catch {
      setFeedback({ type: 'err', text: 'Selected file is not a valid Paanagam encrypted backup JSON file.' });
    }
  };

  const handlePreviewRestore = async () => {
    if (restorePassphrase.length < 10) {
      setFeedback({ type: 'err', text: 'Enter the recovery passphrase (10+ characters) used when creating this backup.' });
      return;
    }
    setRestoreBusy(true);
    setFeedback(null);
    try {
      const driveToken = getGoogleDriveAccessToken();
      const res = await apiRequest<{ preview: RestorePreview; envelope: any }>(
        `/api/v1/restaurants/${restaurantId}/master/backups/restore/preview`,
        {
          method: 'POST',
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
          body: JSON.stringify({
            passphrase: restorePassphrase,
            envelope: restoreSource === 'local' ? uploadedEnvelope : undefined,
            driveFileId: restoreSource === 'drive' ? selectedDriveFileId : undefined,
          }),
        }
      );
      setRestorePreview(res.preview);
      setRestoreEnvelopeVerified(res.envelope);
      setRestoreReport(null);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to decrypt or verify backup.' });
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleApplyRestore = async () => {
    if (!restoreEnvelopeVerified) return;
    if (restoreMode === 'full_replace' && !confirmFullReplace) {
      setFeedback({ type: 'err', text: 'Check the full-replace confirmation box before proceeding.' });
      return;
    }
    setRestoreBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ report: RestoreReport }>(
        `/api/v1/restaurants/${restaurantId}/master/backups/restore/apply`,
        {
          method: 'POST',
          body: JSON.stringify({
            passphrase: restorePassphrase,
            envelope: restoreEnvelopeVerified,
            mode: restoreMode,
            confirmFullReplace,
          }),
        }
      );
      setRestoreReport(res.report);
      setRestorePassphrase('');
      await loadBackups();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Restore execution failed.' });
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleScanTestData = async () => {
    setCleanupBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ preview: TestDataPreview }>(
        `/api/v1/restaurants/${restaurantId}/master/test-data/preview`
      );
      setTestPreview(res.preview);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Test-data provenance scan failed.' });
    } finally {
      setCleanupBusy(false);
    }
  };

  const handleExecuteCleanup = async () => {
    if (!confirmCleanupChecked || cleanupPassphrase.length < 10) {
      setFeedback({
        type: 'err',
        text: 'Enter a 10+ character passphrase for the mandatory pre-cleanup encrypted safety backup and confirm cleanup.',
      });
      return;
    }
    setCleanupBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ report: any }>(
        `/api/v1/restaurants/${restaurantId}/master/test-data/cleanup`,
        {
          method: 'POST',
          body: JSON.stringify({
            passphrase: cleanupPassphrase,
            confirmCleanup: true,
          }),
        }
      );
      setCleanupPassphrase('');
      setConfirmCleanupChecked(false);
      setFeedback({
        type: 'ok',
        text: `Removed ${res.report.deletedCount} verified test/seed record(s). Genuine records preserved (${res.report.genuineCountAfter}/${res.report.genuineCountBefore}). Pre-cleanup backup ID: ${res.report.preCleanupBackupId}.`,
      });
      await handleScanTestData();
      await loadBackups();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Test-data cleanup failed.' });
    } finally {
      setCleanupBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. Create Encrypted Backup */}
      <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
              <span>Create AES-256-GCM Encrypted Backup</span>
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Zero-knowledge scrypt key derivation · Random salt &amp; nonce · Secrets excluded · Retention: 7 daily, 4 weekly, 12 monthly (02:00 AM IST)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleConnectDrive()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
          >
            <Cloud className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
            <span>{driveConnected ? 'Google Drive Active' : 'Connect Google Drive'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
              Recovery Passphrase (min 10 chars — never stored)
            </span>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter strong recovery passphrase"
              className="w-full px-3 py-2.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] text-xs text-[#3B261C] dark:text-[#FFF8E7]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
              Optional Checkpoint Note
            </span>
            <input
              type="text"
              value={backupNotes}
              onChange={(e) => setBackupNotes(e.target.value)}
              placeholder="e.g. Pre-festival menu update"
              className="w-full px-3 py-2.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] text-xs text-[#3B261C] dark:text-[#FFF8E7]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer">
            <input
              type="checkbox"
              checked={uploadToDrive}
              onChange={(e) => setUploadToDrive(e.target.checked)}
              className="rounded"
            />
            <span>Also upload to Google Drive folder &ldquo;Paanagam Intelligence Backups&rdquo; when connected</span>
          </label>
          <button
            type="button"
            disabled={creatingBackup}
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium disabled:opacity-60 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{creatingBackup ? 'Encrypting & Verifying...' : 'Create & Download Encrypted Backup'}</span>
          </button>
        </div>
      </section>

      {/* 2. 11-Step Staged Restore Wizard */}
      <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
            <span>11-Step Staged Backup Restore Wizard</span>
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
            Verifies GCM auth tag, SHA-256 checksums, schema compatibility, diff preview, automatic pre-restore checkpoint, and rollback on failure.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRestoreSource('local')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              restoreSource === 'local'
                ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                : 'border border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD]'
            }`}
          >
            Upload Local .paanagam.enc File
          </button>
          <button
            type="button"
            onClick={() => setRestoreSource('drive')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              restoreSource === 'drive'
                ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                : 'border border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD]'
            }`}
          >
            Select from Google Drive ({driveFiles.length})
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {restoreSource === 'local' ? (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                Encrypted Backup File (.paanagam.enc)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="file"
                  accept=".enc,.json"
                  onChange={(e) => void handleLocalFileUpload(e.target.files?.[0] || null)}
                  className="text-xs text-[#6B5142] dark:text-[#D4C2AD]"
                />
                {uploadedFileName && (
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 truncate">
                    {uploadedFileName}
                  </span>
                )}
              </div>
            </label>
          ) : (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                Google Drive Archive
              </span>
              <select
                value={selectedDriveFileId}
                onChange={(e) => setSelectedDriveFileId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] text-xs text-[#3B261C] dark:text-[#FFF8E7]"
              >
                <option value="">Select backup archive...</option>
                {driveFiles.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({new Date(f.createdTime).toLocaleDateString()})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7]">
              Decryption Passphrase
            </span>
            <input
              type="password"
              value={restorePassphrase}
              onChange={(e) => setRestorePassphrase(e.target.value)}
              placeholder="Enter recovery passphrase"
              className="w-full px-3 py-2.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] text-xs text-[#3B261C] dark:text-[#FFF8E7]"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={restoreBusy}
          onClick={() => void handlePreviewRestore()}
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg border border-[#3B261C] dark:border-[#D6A437] text-[#3B261C] dark:text-[#FFF8E7] text-xs font-medium cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{restoreBusy ? 'Decrypting & Inspecting...' : 'Step 1–5: Verify Integrity & Preview Diff'}</span>
        </button>

        {restorePreview && (
          <div className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1C130E] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                SHA-256 &amp; AES-256-GCM Verified · Schema v{restorePreview.schemaVersion}
              </span>
              <span className="text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                {restorePreview.totalBackupRecords} backup record(s) · {new Date(restorePreview.createdAt).toLocaleString()}
              </span>
            </div>

            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD]">
                  <tr>
                    <th className="py-1.5 pr-3">Collection</th>
                    <th className="py-1.5 pr-3">In Backup</th>
                    <th className="py-1.5 pr-3">Current</th>
                    <th className="py-1.5 pr-3">Insert</th>
                    <th className="py-1.5 pr-3">Update</th>
                    <th className="py-1.5">Unchanged</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DEC8]/60 dark:divide-[#3E2B21]/60">
                  {restorePreview.collectionDiffs
                    .filter((d) => d.backupCount > 0 || d.existingCount > 0)
                    .map((d) => (
                      <tr key={d.collection}>
                        <td className="py-1.5 pr-3 font-mono text-[11px]">{d.collection}</td>
                        <td className="py-1.5 pr-3">{d.backupCount}</td>
                        <td className="py-1.5 pr-3">{d.existingCount}</td>
                        <td className="py-1.5 pr-3 text-emerald-700 dark:text-emerald-400">+{d.wouldInsert}</td>
                        <td className="py-1.5 pr-3 text-[#C66A32] dark:text-[#D6A437]">{d.wouldUpdate}</td>
                        <td className="py-1.5">{d.wouldKeepUnchanged}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>

            <div className="space-y-2 pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'merge'}
                    onChange={() => {
                      setRestoreMode('merge');
                      setConfirmFullReplace(false);
                    }}
                  />
                  <span>Non-Destructive Merge (Recommended — never deletes newer records)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-[#C66A32] dark:text-[#D6A437]">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'full_replace'}
                    onChange={() => setRestoreMode('full_replace')}
                  />
                  <span>Full Replace (Destructive)</span>
                </label>
              </div>

              {restoreMode === 'full_replace' && (
                <label className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmFullReplace}
                    onChange={(e) => setConfirmFullReplace(e.target.checked)}
                  />
                  <span>I understand Full Replace removes records absent from this archive after creating an automatic pre-restore checkpoint.</span>
                </label>
              )}

              <button
                type="button"
                disabled={restoreBusy}
                onClick={() => void handleApplyRestore()}
                className="px-4 py-2.5 min-h-[42px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
              >
                {restoreBusy ? 'Creating Checkpoint & Restoring...' : 'Step 6–11: Create Pre-Restore Backup & Execute Restore'}
              </button>
            </div>
          </div>
        )}

        {restoreReport && (
          <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 text-xs space-y-2">
            <p className="font-semibold text-emerald-900 dark:text-emerald-200">
              Restore Report ({restoreReport.status}) · Inserted {restoreReport.insertedCount} · Updated{' '}
              {restoreReport.updatedCount} · Skipped {restoreReport.skippedCount} · Deleted{' '}
              {restoreReport.deletedCount}
            </p>
            <ul className="space-y-0.5 text-[11px] text-emerald-800 dark:text-emerald-300">
              {restoreReport.stepsCompleted.map((s, idx) => (
                <li key={idx}>• {s}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 3. Verified Backup History */}
      <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
            Verified Encrypted Backup Manifests ({manifests.length})
          </h3>
          <button
            type="button"
            onClick={() => void loadBackups()}
            className="inline-flex items-center gap-1 text-xs text-[#C66A32] dark:text-[#D6A437] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {manifests.length === 0 ? (
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
            No encrypted backups created yet. Create your first baseline archive above.
          </p>
        ) : (
          <div className="divide-y divide-[#E8DEC8] dark:divide-[#3E2B21]">
            {manifests.map((m) => (
              <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">{m.fileName}</p>
                  <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                    {new Date(m.createdAt).toLocaleString()} · {m.totalRecords} records ·{' '}
                    {(m.sizeBytes / 1024).toFixed(1)} KB · {m.storageLocation} · Tier: {m.tier}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{m.verified ? 'VERIFIED' : m.status}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Provenance-Only Safe Test-Data Cleanup */}
      <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
              <span>Safe Test-Data Audit &amp; Cleanup</span>
            </h3>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Identifies test/seed records strictly by explicit provenance markers (never by name substrings). Requires a pre-cleanup encrypted backup.
            </p>
          </div>
          <button
            type="button"
            disabled={cleanupBusy}
            onClick={() => void handleScanTestData()}
            className="px-3.5 py-2 min-h-[38px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
          >
            {cleanupBusy ? 'Scanning...' : 'Preview Test Records'}
          </button>
        </div>

        {testPreview && (
          <div className="rounded-lg bg-[#FFF8E7]/60 dark:bg-[#1C130E] border border-[#E8DEC8] dark:border-[#3E2B21] p-4 space-y-3 text-xs">
            <p className="font-medium text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
              Scanned {testPreview.totalScanned} record(s): {testPreview.genuineCount} genuine business record(s) protected ·{' '}
              {testPreview.testRecordCount} verified test/seed record(s) found.
            </p>

            {testPreview.candidates.length > 0 && (
              <>
                <div className="max-h-40 overflow-y-auto divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]/70">
                  {testPreview.candidates.map((c) => (
                    <div key={`${c.collection}_${c.docId}`} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className="font-mono text-[11px]">{c.collection}</span> · {c.summary}
                      </span>
                      <span className="text-[11px] text-[#C66A32] dark:text-[#D6A437] shrink-0">
                        {c.markerField}={c.markerValue}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21] space-y-3">
                  <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      A pre-cleanup AES-256-GCM safety backup will be created automatically before deleting these {testPreview.testRecordCount} test record(s).
                    </span>
                  </div>
                  <input
                    type="password"
                    value={cleanupPassphrase}
                    onChange={(e) => setCleanupPassphrase(e.target.value)}
                    placeholder="Passphrase for mandatory pre-cleanup safety backup (10+ chars)"
                    className="w-full max-w-md px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs"
                  />
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmCleanupChecked}
                      onChange={(e) => setConfirmCleanupChecked(e.target.checked)}
                    />
                    <span>Confirm removal of only the verified provenance-marked test records listed above.</span>
                  </label>
                  <button
                    type="button"
                    disabled={cleanupBusy}
                    onClick={() => void handleExecuteCleanup()}
                    className="px-4 py-2 min-h-[40px] rounded-lg bg-[#C66A32] text-white text-xs font-medium cursor-pointer"
                  >
                    Backup &amp; Clean Verified Test Records
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
