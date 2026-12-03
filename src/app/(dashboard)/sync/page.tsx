"use client";

import { useState } from "react";
import { apiDownload, apiFetch, fmtNative, IS_PWA_MODE, usePrivacyMask } from "@/lib/client-api";
import type { SyncPreviewResult } from "@/lib/core/sync-engine";

export default function SyncPage() {
  const masked = usePrivacyMask();
  const [exportPassphrase, setExportPassphrase] = useState("");
  const [exportConfirm, setExportConfirm] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState("");

  const [importFileName, setImportFileName] = useState("");
  const [importContent, setImportContent] = useState("");
  const [importPassphrase, setImportPassphrase] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<SyncPreviewResult | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<{ added: number; updated: number } | null>(null);
  const [error, setError] = useState("");

  async function handleExport(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setExportMsg("");
    if (exportPassphrase.length < 8) {
      setError("Sync passphrase must be at least 8 characters.");
      return;
    }
    if (exportPassphrase !== exportConfirm) {
      setError("Sync passphrases do not match.");
      return;
    }
    setExporting(true);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await apiDownload(
        "/api/sync/export",
        { passphrase: exportPassphrase },
        `finledger-sync-${stamp}.flsync`
      );
      setExportPassphrase("");
      setExportConfirm("");
      setExportMsg(
        `Encrypted snapshot downloaded. Transfer it privately via AirDrop or USB/Files (avoid unencrypted chat backups).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export encrypted snapshot");
    } finally {
      setExporting(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setError("");
    setPreview(null);
    setCommitResult(null);
    const file = e.target.files?.[0];
    if (!file) {
      setImportFileName("");
      setImportContent("");
      return;
    }
    setImportFileName(file.name);
    const text = await file.text();
    setImportContent(text);
  }

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setCommitResult(null);
    if (!importContent) {
      setError("Choose a .flsync file first.");
      return;
    }
    if (importPassphrase.length < 8) {
      setError("Enter the sync passphrase (at least 8 characters).");
      return;
    }
    setPreviewing(true);
    try {
      const res = await apiFetch<{ preview: SyncPreviewResult }>("/api/sync/preview", {
        method: "POST",
        body: JSON.stringify({
          fileContent: importContent,
          passphrase: importPassphrase,
        }),
      });
      setPreview(res.preview);
      setSelectedKeys(
        new Set(res.preview.items.filter((i) => i.selectedByDefault).map((i) => i.key))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to decrypt or verify .flsync file");
    } finally {
      setPreviewing(false);
    }
  }

  function toggleKey(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectAllChanges(include: boolean) {
    if (!preview) return;
    if (!include) {
      setSelectedKeys(new Set());
      return;
    }
    setSelectedKeys(
      new Set(preview.items.filter((i) => i.action !== "skip").map((i) => i.key))
    );
  }

  async function handleCommit() {
    if (!preview || selectedKeys.size === 0) return;
    setError("");
    setCommitting(true);
    try {
      const res = await apiFetch<{ result: { added: number; updated: number } }>(
        "/api/sync/commit",
        {
          method: "POST",
          body: JSON.stringify({
            fileContent: importContent,
            passphrase: importPassphrase,
            selectedKeys: Array.from(selectedKeys),
          }),
        }
      );
      setCommitResult(res.result);
      setPreview(null);
      setImportContent("");
      setImportFileName("");
      setImportPassphrase("");
      window.dispatchEvent(new CustomEvent("finledger:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync commit failed");
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold">Encrypted Sync &amp; Import (.flsync)</h1>
        <p className="text-xs text-[var(--muted)]">
          Manually sync between Mac ({IS_PWA_MODE ? "Master Vault" : "this device"}) and iPhone PWA with
          AES-256-GCM encryption, full diff verification, and selective commit. No cloud servers involved.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/50 text-xs text-red-300">
          {error}
        </div>
      )}

      {commitResult && (
        <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/50 text-xs text-emerald-300">
          Sync committed successfully: {commitResult.added} added, {commitResult.updated} updated.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleExport}
          className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3 text-xs"
        >
          <div>
            <h2 className="text-sm font-semibold">1. Export Encrypted Snapshot</h2>
            <p className="text-[var(--muted)] mt-0.5">
              Downloads an AES-256-GCM encrypted <code>.flsync</code> file of your entire ledger from this device.
            </p>
          </div>
          <div>
            <label className="block text-[var(--muted)] mb-1">Sync Passphrase (min 8 chars)</label>
            <input
              type="password"
              value={exportPassphrase}
              onChange={(e) => setExportPassphrase(e.target.value)}
              placeholder="Enter strong transfer passphrase"
              className="w-full px-3 py-2 rounded border border-[var(--border)] bg-[var(--bg)]"
            />
          </div>
          <div>
            <label className="block text-[var(--muted)] mb-1">Confirm Passphrase</label>
            <input
              type="password"
              value={exportConfirm}
              onChange={(e) => setExportConfirm(e.target.value)}
              placeholder="Re-enter transfer passphrase"
              className="w-full px-3 py-2 rounded border border-[var(--border)] bg-[var(--bg)]"
            />
          </div>
          <button
            type="submit"
            disabled={exporting}
            className="w-full py-2 rounded bg-[var(--primary)] text-white font-medium disabled:opacity-50"
          >
            {exporting ? "Encrypting & Downloading..." : "Export Encrypted .flsync"}
          </button>
          {exportMsg && <div className="text-emerald-400">{exportMsg}</div>}
        </form>

        <form
          onSubmit={handlePreview}
          className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3 text-xs"
        >
          <div>
            <h2 className="text-sm font-semibold">2. Verify &amp; Import Snapshot</h2>
            <p className="text-[var(--muted)] mt-0.5">
              Step 1 verifies and previews every Add/Update/Skip and account balance impact before changing anything.
            </p>
          </div>
          <div>
            <label className="block text-[var(--muted)] mb-1">Choose .flsync File</label>
            <input
              type="file"
              accept=".flsync,application/json,.json"
              onChange={handleFileChange}
              className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-[var(--border)] file:bg-[var(--bg)] file:text-slate-200"
            />
            {importFileName && (
              <div className="text-[11px] text-[var(--muted)] mt-1">Selected: {importFileName}</div>
            )}
          </div>
          <div>
            <label className="block text-[var(--muted)] mb-1">Decrypt Passphrase</label>
            <input
              type="password"
              value={importPassphrase}
              onChange={(e) => setImportPassphrase(e.target.value)}
              placeholder="Passphrase used during export"
              className="w-full px-3 py-2 rounded border border-[var(--border)] bg-[var(--bg)]"
            />
          </div>
          <button
            type="submit"
            disabled={previewing || !importContent}
            className="w-full py-2 rounded border border-[var(--primary)] text-[var(--primary)] hover:bg-[var(--primary)] hover:text-white font-medium disabled:opacity-50"
          >
            {previewing ? "Decrypting & Computing Diff..." : "Verify & Preview Changes"}
          </button>
        </form>
      </div>

      {preview && (
        <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">3. Verification Preview (Nothing Saved Yet)</h2>
              <p className="text-[var(--muted)]">
                Source: <span className="font-mono">{preview.sourceDevice}</span> • Profile:{" "}
                <span className="font-mono">{preview.sourceUserId}</span> • Exported:{" "}
                {new Date(preview.exportedAt).toLocaleString()}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="px-2 py-1 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800/40">
                +{preview.summary.add} Add
              </span>
              <span className="px-2 py-1 rounded bg-amber-950/60 text-amber-300 border border-amber-800/40">
                ~{preview.summary.update} Update
              </span>
              <span className="px-2 py-1 rounded bg-slate-800 text-slate-300">
                ={preview.summary.skip} Skip
              </span>
            </div>
          </div>

          {preview.balanceImpacts.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold text-slate-200">Projected Account Balance Impact</h3>
              <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[var(--bg)] text-[var(--muted)]">
                    <tr>
                      <th className="p-2.5">Account</th>
                      <th className="p-2.5 text-right">Current</th>
                      <th className="p-2.5 text-right">Net Delta</th>
                      <th className="p-2.5 text-right">Projected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.balanceImpacts.map((imp) => (
                      <tr key={imp.accountId} className="border-t border-[var(--border)]">
                        <td className="p-2.5 font-medium">{imp.accountName}</td>
                        <td className="p-2.5 text-right font-mono">
                          {masked ? "••••" : fmtNative(imp.currentBalanceMinor, imp.currency)}
                        </td>
                        <td
                          className={`p-2.5 text-right font-mono ${
                            imp.deltaMinor >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {masked
                            ? "••••"
                            : `${imp.deltaMinor >= 0 ? "+" : ""}${fmtNative(imp.deltaMinor, imp.currency)}`}
                        </td>
                        <td className="p-2.5 text-right font-mono font-semibold">
                          {masked ? "••••" : fmtNative(imp.projectedBalanceMinor, imp.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-200">
                Detailed Diff ({selectedKeys.size} selected to apply)
              </h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => selectAllChanges(true)}
                  className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  Select All Changes
                </button>
                <button
                  type="button"
                  onClick={() => selectAllChanges(false)}
                  className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  Unselect All
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-96 border border-[var(--border)] rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[var(--bg)] text-[var(--muted)] sticky top-0">
                  <tr>
                    <th className="p-2.5 w-8">Use</th>
                    <th className="p-2.5">Action</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Item</th>
                    <th className="p-2.5">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((item) => {
                    const isSkip = item.action === "skip";
                    return (
                      <tr
                        key={item.key}
                        className={`border-t border-[var(--border)] ${isSkip ? "opacity-55" : ""}`}
                      >
                        <td className="p-2.5">
                          <input
                            type="checkbox"
                            disabled={isSkip}
                            checked={selectedKeys.has(item.key)}
                            onChange={() => toggleKey(item.key)}
                          />
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded uppercase text-[10px] font-semibold ${
                              item.action === "add"
                                ? "bg-emerald-950 text-emerald-300"
                                : item.action === "update"
                                ? "bg-amber-950 text-amber-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {item.action}
                          </span>
                        </td>
                        <td className="p-2.5 capitalize">{item.entityType}</td>
                        <td className="p-2.5 font-medium">{item.title}</td>
                        <td className="p-2.5 text-[var(--muted)]">
                          <div>{item.detail}</div>
                          {item.beforeSummary && item.afterSummary && (
                            <div className="text-[11px] text-slate-300 mt-0.5">
                              {item.beforeSummary} → {item.afterSummary}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setSelectedKeys(new Set());
              }}
              className="px-4 py-2 rounded border border-[var(--border)]"
            >
              Discard Preview
            </button>
            <button
              type="button"
              disabled={committing || selectedKeys.size === 0}
              onClick={handleCommit}
              className="px-5 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-50"
            >
              {committing ? "Committing..." : `Final Submit (${selectedKeys.size} changes)`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
