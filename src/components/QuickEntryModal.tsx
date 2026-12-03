"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";

export type AccountDto = {
  id: string;
  name: string;
  category: string;
  currency: "INR" | "USD";
  balanceMinor: number;
};

export type CategoryDto = {
  id: string;
  name: string;
  kind: "expense" | "income";
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export function QuickEntryModal({ open, onClose, onSaved }: Props) {
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [entryType, setEntryType] = useState<
    "expense" | "saving" | "transfer" | "salary_credit" | "adjustment" | "expense_refund"
  >("expense");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  const [occurredAt, setOccurredAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [sourceAccountId, setSourceAccountId] = useState("");
  const [destinationAccountId, setDestinationAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [newCategoryMode, setNewCategoryMode] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    Promise.all([
      apiFetch<{ accounts: AccountDto[] }>("/api/accounts"),
      apiFetch<{ categories: CategoryDto[] }>("/api/categories"),
    ])
      .then(([aRes, cRes]) => {
        setAccounts(aRes.accounts);
        setCategories(cRes.categories);
        if (aRes.accounts.length > 0 && !sourceAccountId) {
          setSourceAccountId(aRes.accounts[0].id);
        }
        if (aRes.accounts.length > 1 && !destinationAccountId) {
          setDestinationAccountId(aRes.accounts[1].id);
        } else if (aRes.accounts.length === 1 && !destinationAccountId) {
          setDestinationAccountId(aRes.accounts[0].id);
        }
        const firstExpCat = cRes.categories.find((c) => c.kind === "expense");
        if (firstExpCat && !categoryId) setCategoryId(firstExpCat.id);
      })
      .catch((e) => setError(e.message));
  }, [open]);

  if (!open) return null;

  const bankAccounts = accounts.filter((a) =>
    ["bank_checking", "bank_savings", "credit_card", "cash"].includes(a.category)
  );
  const savingDestinations = accounts.filter((a) =>
    ["fixed_deposit", "recurring_deposit", "debt_mf", "ppf_epf", "brokerage", "bank_savings"].includes(a.category)
  );

  async function handleAddCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    setError("");
    try {
      const kind = entryType === "salary_credit" ? "income" : "expense";
      const res = await apiFetch<{ category: CategoryDto }>("/api/categories", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, kind, monthlyBudget: 0 }),
      });
      setCategories((prev) =>
        prev.some((c) => c.id === res.category.id) ? prev : [...prev, res.category]
      );
      setCategoryId(res.category.id);
      setNewCategoryName("");
      setNewCategoryMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError("Enter a valid positive amount");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/api/transactions", {
        method: "POST",
        body: JSON.stringify({
          entryType,
          amount: num,
          currency,
          occurredAt,
          sourceAccountId:
            entryType === "salary_credit" || entryType === "adjustment" || entryType === "expense_refund"
              ? null
              : sourceAccountId || null,
          destinationAccountId: entryType === "expense" ? null : destinationAccountId || null,
          categoryId:
            entryType === "expense" || entryType === "salary_credit" || entryType === "expense_refund"
              ? categoryId || null
              : null,
          note: note.trim(),
        }),
      });
      setAmount("");
      setNote("");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save entry");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Add Ledger Entry</h3>
          <button onClick={onClose} className="text-xs text-[var(--muted)] hover:text-white">
            ✕ Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {(
              [
                ["expense", "Expense"],
                ["saving", "Saving"],
                ["transfer", "Transfer"],
                ["salary_credit", "Salary Credit"],
                ["adjustment", "Adjustment / Received"],
                ["expense_refund", "Expense Refund / Split"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setEntryType(val);
                  setNewCategoryMode(false);
                  if (val === "expense" || val === "salary_credit" || val === "expense_refund") {
                    const targetKind = val === "salary_credit" ? "income" : "expense";
                    const first = categories.find((c) => c.kind === targetKind);
                    setCategoryId(first?.id ?? "");
                  }
                }}
                className={`py-1.5 px-2 rounded-md font-medium border ${
                  entryType === val
                    ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                    : "border-[var(--border)] text-[var(--muted)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {accounts.length === 0 && (
            <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
              Add at least one Bank / Saving account first under <strong>All Savings &amp; Banks</strong>.
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 block space-y-1">
              <span className="text-[var(--muted)]">Amount</span>
              <input
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">Currency</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as "INR" | "USD")}
                className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[var(--muted)]">Transaction Date</span>
            <input
              type="date"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
              className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
            />
          </label>

          {entryType !== "salary_credit" && entryType !== "adjustment" && entryType !== "expense_refund" && (
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">From Account</span>
              <select
                value={sourceAccountId}
                onChange={(e) => setSourceAccountId(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                {(bankAccounts.length > 0 ? bankAccounts : accounts).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </label>
          )}

          {entryType !== "expense" && (
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">
                {entryType === "saving"
                  ? "Destination Saving Option (Not counted as Expense)"
                  : entryType === "transfer"
                  ? "Destination Bank Account (Excluded from Expenses)"
                  : entryType === "adjustment"
                  ? "Credited Account (Excluded from Income)"
                  : entryType === "expense_refund"
                  ? "Credited Account (Offsets Expense Category)"
                  : "Credited Bank Account"}
              </span>
              <select
                value={destinationAccountId}
                onChange={(e) => setDestinationAccountId(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                {(entryType === "saving" && savingDestinations.length > 0
                  ? savingDestinations
                  : accounts
                ).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.category.replace("_", " ")})
                  </option>
                ))}
              </select>
            </label>
          )}

          {(entryType === "expense" || entryType === "salary_credit" || entryType === "expense_refund") && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Category</span>
                <button
                  type="button"
                  onClick={() => setNewCategoryMode((v) => !v)}
                  className="text-blue-400 hover:underline"
                >
                  {newCategoryMode ? "Cancel" : "+ New Category"}
                </button>
              </div>
              {newCategoryMode ? (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="e.g. Term Life Insurance"
                    className="flex-1 px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="px-3 py-1.5 rounded bg-[var(--primary)] text-white font-medium"
                  >
                    Add
                  </button>
                </div>
              ) : (
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  <option value="">Uncategorized</option>
                  {categories
                    .filter((c) => c.kind === (entryType === "salary_credit" ? "income" : "expense"))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-[var(--muted)]">Note / Description</span>
            <input
              type="text"
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Monthly SIP, Groceries, Salary..."
              className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
            />
          </label>

          {error && <div className="text-red-400">{error}</div>}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-[var(--border)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || accounts.length === 0}
              className="px-4 py-1.5 rounded bg-[var(--primary)] text-white font-medium disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Entry"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
