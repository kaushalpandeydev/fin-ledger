"use client";

import { useEffect, useState } from "react";
import type { AccountDto, CategoryDto } from "@/components/QuickEntryModal";
import { apiFetch } from "@/lib/client-api";
import { parseSmsTextBatch, type QuickPrefillDraft } from "@/lib/core/sms-parser";

type TxSummary = {
  id: string;
  occurredAt: string;
  amountMinor: number;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
};

type BatchRow = QuickPrefillDraft & {
  key: string;
  selected: boolean;
  amountInput: string;
};

type Props = {
  open: boolean;
  initialDrafts?: QuickPrefillDraft[] | null;
  onClose: () => void;
  onSaved: () => void;
};

function toRows(drafts: QuickPrefillDraft[], accounts: AccountDto[]): BatchRow[] {
  const defaultSrc = accounts[0]?.id ?? null;
  const defaultDst = accounts[1]?.id ?? accounts[0]?.id ?? null;
  return drafts.map((d, idx) => ({
    ...d,
    key: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
    selected: !d.isDuplicate && d.amount !== null && d.amount > 0,
    amountInput: d.amount !== null ? String(d.amount) : "",
    sourceAccountId:
      d.entryType === "salary_credit" ? null : d.sourceAccountId ?? defaultSrc,
    destinationAccountId:
      d.entryType === "expense"
        ? null
        : d.destinationAccountId ?? (d.entryType === "salary_credit" ? defaultSrc : defaultDst),
  }));
}

export function SmsBatchModal({ open, initialDrafts, onClose, onSaved }: Props) {
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [existingTx, setExistingTx] = useState<TxSummary[]>([]);
  const [rawSms, setRawSms] = useState("");
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError("");
    setLoadingMeta(true);
    Promise.all([
      apiFetch<{ accounts: AccountDto[] }>("/api/accounts"),
      apiFetch<{ categories: CategoryDto[] }>("/api/categories"),
      apiFetch<{ transactions: TxSummary[] }>("/api/transactions"),
    ])
      .then(([aRes, cRes, tRes]) => {
        if (!active) return;
        setAccounts(aRes.accounts);
        setCategories(cRes.categories);
        setExistingTx(tRes.transactions);
        if (initialDrafts && initialDrafts.length > 0) {
          setRows(toRows(initialDrafts, aRes.accounts));
        } else {
          setRows([]);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Failed to load ledger metadata");
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });
    return () => {
      active = false;
    };
  }, [open, initialDrafts]);

  if (!open) return null;

  function handleParseSms() {
    setError("");
    const parsed = parseSmsTextBatch(rawSms, accounts, categories, existingTx);
    if (parsed.length === 0) {
      setError("No transaction amounts found. Paste full bank/UPI SMS messages (e.g. Rs.450 debited...).");
      return;
    }
    setRows((prev) => [...prev, ...toRows(parsed, accounts)]);
    setRawSms("");
  }

  function addBlankRow() {
    const firstAcct = accounts[0]?.id ?? null;
    const firstCat = categories.find((c) => c.kind === "expense")?.id ?? null;
    setRows((prev) => [
      ...prev,
      {
        key: `${Date.now()}-manual-${prev.length}`,
        selected: true,
        entryType: "expense",
        amount: null,
        amountInput: "",
        currency: "INR",
        occurredAt: new Date().toISOString().slice(0, 10),
        sourceAccountId: firstAcct,
        destinationAccountId: null,
        categoryId: firstCat,
        note: "",
        bankHint: "",
        isDuplicate: false,
      },
    ]);
  }

  function updateRow(key: string, patch: Partial<BatchRow>) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.entryType) {
          if (patch.entryType === "expense") {
            next.destinationAccountId = null;
            next.sourceAccountId = next.sourceAccountId ?? accounts[0]?.id ?? null;
            next.categoryId =
              categories.find((c) => c.kind === "expense")?.id ?? next.categoryId;
          } else if (patch.entryType === "salary_credit") {
            next.sourceAccountId = null;
            next.destinationAccountId = next.destinationAccountId ?? accounts[0]?.id ?? null;
            next.categoryId =
              categories.find((c) => c.kind === "income")?.id ?? next.categoryId;
          } else {
            next.sourceAccountId = next.sourceAccountId ?? accounts[0]?.id ?? null;
            next.destinationAccountId =
              next.destinationAccountId ?? accounts[1]?.id ?? accounts[0]?.id ?? null;
            next.categoryId = null;
          }
        }
        return next;
      })
    );
  }

  function removeRow(key: string) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  const selectedRows = rows.filter((r) => r.selected);

  async function handleSaveSelected() {
    setError("");
    if (selectedRows.length === 0) {
      setError("Select at least one parsed entry to save.");
      return;
    }

    for (const row of selectedRows) {
      const amt = Number(row.amountInput);
      if (!Number.isFinite(amt) || amt <= 0) {
        setError("Every selected row must have a positive amount.");
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.occurredAt)) {
        setError("Every selected row must have a valid YYYY-MM-DD date.");
        return;
      }
    }

    setSaving(true);
    try {
      for (const row of selectedRows) {
        const amt = Number(row.amountInput);
        await apiFetch("/api/transactions", {
          method: "POST",
          body: JSON.stringify({
            entryType: row.entryType,
            amount: amt,
            currency: row.currency,
            occurredAt: row.occurredAt,
            sourceAccountId:
              row.entryType === "salary_credit" ? null : row.sourceAccountId || null,
            destinationAccountId:
              row.entryType === "expense" ? null : row.destinationAccountId || null,
            categoryId:
              row.entryType === "expense" || row.entryType === "salary_credit"
                ? row.categoryId || null
                : null,
            note: row.note.trim(),
          }),
        });
      }
      setRows([]);
      setRawSms("");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save batch entries");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-semibold">
              SMS Quick-Add &amp; Missed SMS Batch Queue
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Paste 1 or multiple missed bank/UPI SMS messages below, review matches, and save in one tap.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-[var(--muted)] hover:text-white shrink-0"
          >
            ✕ Close
          </button>
        </div>

        <div className="space-y-2">
          <textarea
            value={rawSms}
            onChange={(e) => setRawSms(e.target.value)}
            rows={4}
            placeholder={
              "Paste 1 to 10+ Indian Bank/UPI SMS messages (separated by blank lines or new SMS headers):\nRs 450.00 debited from A/c XX1234 on 03-12-26 to Swiggy via UPI\nRs 1,299 spent using HDFC Card **4321 at Amazon on 03-12-26"
            }
            className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingMeta || !rawSms.trim()}
              onClick={handleParseSms}
              className="px-3 py-1.5 rounded-md bg-[var(--primary)] text-white text-xs font-medium disabled:opacity-50"
            >
              Parse SMS Messages
            </button>
            <button
              type="button"
              disabled={loadingMeta}
              onClick={addBlankRow}
              className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] text-xs"
            >
              + Add Blank Row
            </button>
            {rows.length > 0 && (
              <span className="text-xs text-[var(--muted)] ml-auto">
                {selectedRows.length} of {rows.length} selected
              </span>
            )}
          </div>
        </div>

        {error && (
          <div className="text-xs text-red-400 bg-red-950/30 border border-red-800/40 rounded px-3 py-2">
            {error}
          </div>
        )}

        <div className="overflow-y-auto space-y-2.5 pr-1 flex-1 min-h-0">
          {rows.length === 0 ? (
            <div className="text-xs text-[var(--muted)] border border-dashed border-[var(--border)] rounded-lg p-6 text-center">
              {loadingMeta
                ? "Loading accounts & categories..."
                : "No parsed entries yet. Paste missed SMS messages above or open via iPhone Shortcut quick-add."}
            </div>
          ) : (
            rows.map((row) => {
              const eligibleCats = categories.filter((c) =>
                row.entryType === "salary_credit" ? c.kind === "income" : c.kind === "expense"
              );
              return (
                <div
                  key={row.key}
                  className={`rounded-lg border p-3 space-y-2.5 text-xs ${
                    row.isDuplicate
                      ? "border-amber-600/60 bg-amber-950/15"
                      : row.selected
                      ? "border-[var(--primary)]/50 bg-[var(--bg)]"
                      : "border-[var(--border)] bg-[var(--bg)]/60 opacity-75"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => updateRow(row.key, { selected: e.target.checked })}
                      />
                      <span>Include</span>
                      {row.bankHint && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 text-[10px]">
                          Bank: {row.bankHint}
                        </span>
                      )}
                      {row.isDuplicate && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-900/60 text-amber-200 text-[10px]">
                          Possible Duplicate
                        </span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() => removeRow(row.key)}
                      className="text-rose-400 hover:underline text-[11px]"
                    >
                      Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    <div>
                      <label className="block text-[10px] text-[var(--muted)] mb-0.5">Type</label>
                      <select
                        value={row.entryType}
                        onChange={(e) =>
                          updateRow(row.key, {
                            entryType: e.target.value as BatchRow["entryType"],
                          })
                        }
                        className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                      >
                        <option value="expense">Expense</option>
                        <option value="salary_credit">Income / Credit</option>
                        <option value="saving">Saving</option>
                        <option value="transfer">Transfer</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--muted)] mb-0.5">Amount</label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          step="0.01"
                          value={row.amountInput}
                          onChange={(e) => updateRow(row.key, { amountInput: e.target.value })}
                          className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)] font-mono"
                        />
                        <select
                          value={row.currency}
                          onChange={(e) =>
                            updateRow(row.key, { currency: e.target.value as "INR" | "USD" })
                          }
                          className="px-1.5 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                        >
                          <option value="INR">INR</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--muted)] mb-0.5">Date</label>
                      <input
                        type="date"
                        value={row.occurredAt}
                        onChange={(e) => updateRow(row.key, { occurredAt: e.target.value })}
                        className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                      />
                    </div>

                    {row.entryType !== "salary_credit" && (
                      <div>
                        <label className="block text-[10px] text-[var(--muted)] mb-0.5">
                          From Account
                        </label>
                        <select
                          value={row.sourceAccountId ?? ""}
                          onChange={(e) =>
                            updateRow(row.key, { sourceAccountId: e.target.value || null })
                          }
                          className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {row.entryType !== "expense" && (
                      <div>
                        <label className="block text-[10px] text-[var(--muted)] mb-0.5">
                          To Account
                        </label>
                        <select
                          value={row.destinationAccountId ?? ""}
                          onChange={(e) =>
                            updateRow(row.key, { destinationAccountId: e.target.value || null })
                          }
                          className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {(row.entryType === "expense" || row.entryType === "salary_credit") && (
                      <div>
                        <label className="block text-[10px] text-[var(--muted)] mb-0.5">
                          Category
                        </label>
                        <select
                          value={row.categoryId ?? ""}
                          onChange={(e) =>
                            updateRow(row.key, { categoryId: e.target.value || null })
                          }
                          className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                        >
                          <option value="">Uncategorized</option>
                          {eligibleCats.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="sm:col-span-2 lg:col-span-1">
                      <label className="block text-[10px] text-[var(--muted)] mb-0.5">
                        Merchant / Note
                      </label>
                      <input
                        type="text"
                        value={row.note}
                        onChange={(e) => updateRow(row.key, { note: e.target.value })}
                        placeholder="Merchant / UPI note"
                        className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--card)]"
                      />
                    </div>
                  </div>

                  {row.rawText && (
                    <div className="text-[10px] text-[var(--muted)] truncate">
                      SMS: {row.rawText}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-[var(--border)] text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || selectedRows.length === 0}
            onClick={handleSaveSelected}
            className="px-4 py-1.5 rounded bg-[var(--primary)] text-white text-xs font-medium disabled:opacity-50"
          >
            {saving
              ? "Saving..."
              : `Save ${selectedRows.length} Selected ${selectedRows.length === 1 ? "Entry" : "Entries"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
