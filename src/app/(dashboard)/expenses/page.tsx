"use client";

import { useEffect, useState } from "react";
import { QuickEntryModal, type AccountDto, type CategoryDto } from "@/components/QuickEntryModal";
import { SmsBatchModal } from "@/components/SmsBatchModal";
import { apiFetch, fmtNative, usePrivacyMask } from "@/lib/client-api";

type TransactionDto = {
  id: string;
  entryType: "expense" | "salary_credit" | "adjustment" | "expense_refund" | "saving" | "transfer";
  amountMinor: number;
  currency: "INR" | "USD";
  occurredAt: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  categoryId: string | null;
  note: string;
};

export default function ExpensesPage() {
  usePrivacyMask();
  const [transactions, setTransactions] = useState<TransactionDto[]>([]);
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [entryType, setEntryType] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editType, setEditType] = useState<"salary_credit" | "adjustment" | "expense_refund">("adjustment");
  const [editCategoryId, setEditCategoryId] = useState<string>("");
  const [editNote, setEditNote] = useState<string>("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const qs = new URLSearchParams();
      if (entryType !== "all") qs.set("entryType", entryType);
      if (accountFilter !== "all") qs.set("accountId", accountFilter);
      if (fromDate) qs.set("fromDate", fromDate);
      if (toDate) qs.set("toDate", toDate);
      if (search.trim()) qs.set("search", search.trim());

      const [txRes, acctRes, catRes] = await Promise.all([
        apiFetch<{ transactions: TransactionDto[] }>(`/api/transactions?${qs.toString()}`),
        apiFetch<{ accounts: AccountDto[] }>("/api/accounts"),
        apiFetch<{ categories: CategoryDto[] }>("/api/categories"),
      ]);
      setTransactions(txRes.transactions);
      setAccounts(acctRes.accounts);
      setCategories(catRes.categories);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load transactions");
    }
  }

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("finledger:refresh", onRefresh);
    return () => window.removeEventListener("finledger:refresh", onRefresh);
  }, [entryType, accountFilter, fromDate, toDate]);

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/transactions/${id}`, { method: "DELETE" });
      load();
      window.dispatchEvent(new CustomEvent("finledger:refresh"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete transaction");
    }
  }

  function startEdit(t: TransactionDto) {
    setEditingId(t.id);
    setEditType(
      t.entryType === "salary_credit" || t.entryType === "adjustment" || t.entryType === "expense_refund"
        ? t.entryType
        : "adjustment"
    );
    setEditCategoryId(t.categoryId ?? "");
    setEditNote(t.note ?? "");
    setError("");
  }

  async function saveEdit(t: TransactionDto) {
    setSavingEdit(true);
    setError("");
    try {
      const payload: {
        entryType?: "salary_credit" | "adjustment" | "expense_refund";
        categoryId: string | null;
        note: string;
      } = {
        categoryId: editCategoryId || null,
        note: editNote.trim(),
      };
      if (
        t.entryType === "salary_credit" ||
        t.entryType === "adjustment" ||
        t.entryType === "expense_refund"
      ) {
        payload.entryType = editType;
      }
      await apiFetch(`/api/transactions/${t.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setEditingId(null);
      load();
      window.dispatchEvent(new CustomEvent("finledger:refresh"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update transaction");
    } finally {
      setSavingEdit(false);
    }
  }

  const acctMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const visibleRows = transactions.filter((t) => {
    const matchesCat =
      categoryFilter === "all" ||
      (categoryFilter === "insurance"
        ? (t.categoryId ? (catMap.get(t.categoryId) || "").toLowerCase().includes("insurance") : false)
        : t.categoryId === categoryFilter);
    const matchesSearch =
      !search.trim() ||
      t.note.toLowerCase().includes(search.toLowerCase()) ||
      (t.categoryId && (catMap.get(t.categoryId) || "").toLowerCase().includes(search.toLowerCase()));
    return matchesCat && matchesSearch;
  });

  const totalExpenses = visibleRows
    .filter((t) => (t.entryType === "expense" || t.entryType === "expense_refund") && t.currency === "INR")
    .reduce((acc, t) => acc + (t.entryType === "expense_refund" ? -t.amountMinor : t.amountMinor), 0);
  const totalInsurancePaid = transactions
    .filter(
      (t) =>
        t.entryType === "expense" &&
        t.currency === "INR" &&
        t.categoryId &&
        (catMap.get(t.categoryId) || "").toLowerCase().includes("insurance")
    )
    .reduce((acc, t) => acc + t.amountMinor, 0);
  const totalSaved = visibleRows
    .filter((t) => t.entryType === "saving" && t.currency === "INR")
    .reduce((acc, t) => acc + t.amountMinor, 0);
  const totalTransfers = visibleRows
    .filter((t) => t.entryType === "transfer" && t.currency === "INR")
    .reduce((acc, t) => acc + t.amountMinor, 0);

  const filteredInrCredits = visibleRows
    .filter((t) => {
      if (t.currency !== "INR") return false;
      if (t.entryType === "salary_credit" || t.entryType === "adjustment" || t.entryType === "expense_refund")
        return true;
      if (accountFilter !== "all" && (t.entryType === "transfer" || t.entryType === "saving")) {
        return t.destinationAccountId === accountFilter;
      }
      return false;
    })
    .reduce((acc, t) => acc + t.amountMinor, 0);

  const filteredInrDebits = visibleRows
    .filter((t) => {
      if (t.currency !== "INR") return false;
      if (t.entryType === "expense") return true;
      if (accountFilter !== "all" && (t.entryType === "transfer" || t.entryType === "saving")) {
        return t.sourceAccountId === accountFilter;
      }
      return false;
    })
    .reduce((acc, t) => acc + t.amountMinor, 0);

  const filteredSingleModeTotal =
    entryType === "expense"
      ? totalExpenses
      : entryType === "saving"
      ? totalSaved
      : entryType === "transfer"
      ? totalTransfers
      : entryType === "salary_credit"
      ? filteredInrCredits
      : categoryFilter !== "all"
      ? totalExpenses
      : filteredInrCredits - filteredInrDebits;

  const isMixedAllMode = entryType === "all" && categoryFilter === "all";

  const categoryTotals = Array.from(
    transactions
      .filter((t) => (t.entryType === "expense" || t.entryType === "expense_refund") && t.currency === "INR")
      .reduce((map, t) => {
        const key = t.categoryId || "uncategorized";
        const delta = t.entryType === "expense_refund" ? -t.amountMinor : t.amountMinor;
        map.set(key, (map.get(key) ?? 0) + delta);
        return map;
      }, new Map<string, number>())
      .entries()
  ).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Expenses, Savings &amp; Transfers</h1>
          <p className="text-xs text-[var(--muted)]">
            Transfers and Saving entries move balances between accounts without inflating Expense totals
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSmsModalOpen(true)}
            className="px-3 py-1.5 rounded-md border border-emerald-600/50 bg-emerald-950/30 text-emerald-300 text-xs font-medium"
          >
            + Paste SMS
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="px-3 py-1.5 rounded-md bg-[var(--primary)] text-white text-xs font-medium"
          >
            + Add Entry
          </button>
        </div>
      </div>

      {error && <div className="text-xs text-red-400">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-[var(--card)] border border-[var(--border)] flex justify-between items-center">
          <span className="text-[var(--muted)]">Filtered Expenses</span>
          <span className="text-base font-semibold font-mono text-rose-400">{fmtNative(totalExpenses, "INR")}</span>
        </div>
        <div
          onClick={() => setCategoryFilter(categoryFilter === "insurance" ? "all" : "insurance")}
          className={`p-3.5 rounded-xl bg-[var(--card)] border flex justify-between items-center cursor-pointer ${
            categoryFilter === "insurance" ? "border-amber-400" : "border-[var(--border)]"
          }`}
          title="Click to filter all Insurance payments"
        >
          <span className="text-[var(--muted)]">Insurance Paid</span>
          <span className="text-base font-semibold font-mono text-amber-400">{fmtNative(totalInsurancePaid, "INR")}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-[var(--card)] border border-[var(--border)] flex justify-between items-center">
          <span className="text-[var(--muted)]">Routed to Savings</span>
          <span className="text-base font-semibold font-mono text-emerald-400">{fmtNative(totalSaved, "INR")}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-[var(--card)] border border-[var(--border)] flex justify-between items-center">
          <span className="text-[var(--muted)]">Self Transfers (Excluded)</span>
          <span className="text-base font-semibold font-mono text-[var(--muted)]">{fmtNative(totalTransfers, "INR")}</span>
        </div>
      </div>

      {categoryTotals.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--muted)]">By Category:</span>
          {categoryTotals.map(([catId, sum]) => {
            const label = catId === "uncategorized" ? "Uncategorized" : catMap.get(catId) || "Other";
            const active = categoryFilter === catId;
            return (
              <button
                key={catId}
                type="button"
                onClick={() => setCategoryFilter(active ? "all" : catId)}
                className={`px-2.5 py-1 rounded-full border ${
                  active
                    ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                    : "bg-[var(--card)] border-[var(--border)] text-[var(--muted)] hover:text-white"
                }`}
              >
                {label}: <span className="font-mono text-[var(--text)]">{fmtNative(sum, "INR")}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search note or category..."
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] w-full sm:w-56"
          />
          <select
            value={entryType}
            onChange={(e) => setEntryType(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
          >
            <option value="all">All Entry Types</option>
            <option value="expense">Expense</option>
            <option value="saving">Saving</option>
            <option value="transfer">Bank Transfer</option>
            <option value="salary_credit">Salary Credit</option>
            <option value="adjustment">Adjustment / Received</option>
            <option value="expense_refund">Expense Refund / Split</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
          >
            <option value="all">All Categories</option>
            <option value="insurance">All Insurance</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
          >
            <option value="all">All Banks / Accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
          />
          <span className="text-[var(--muted)]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[var(--muted)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Type</th>
                <th className="py-2 pr-3 font-medium">Category / Note</th>
                <th className="py-2 pr-3 font-medium">Account Flow</th>
                <th className="py-2 pr-3 text-right font-medium">Amount</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[var(--muted)]">
                    No matching entries found.
                  </td>
                </tr>
              ) : (
                visibleRows.map((t) => {
                  const src = t.sourceAccountId ? acctMap.get(t.sourceAccountId) : null;
                  const dst = t.destinationAccountId ? acctMap.get(t.destinationAccountId) : null;
                  const cat = t.categoryId ? catMap.get(t.categoryId) : null;
                  const isEditing = editingId === t.id;
                  const canSwitchType =
                    t.entryType === "salary_credit" ||
                    t.entryType === "adjustment" ||
                    t.entryType === "expense_refund";
                  return (
                    <tr key={t.id}>
                      <td className="py-2.5 pr-3 font-mono text-[var(--muted)]">{t.occurredAt}</td>
                      <td className="py-2.5 pr-3">
                        {isEditing && canSwitchType ? (
                          <select
                            value={editType}
                            onChange={(e) =>
                              setEditType(e.target.value as "salary_credit" | "adjustment" | "expense_refund")
                            }
                            className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] text-xs"
                          >
                            <option value="salary_credit">salary credit</option>
                            <option value="adjustment">adjustment</option>
                            <option value="expense_refund">expense refund</option>
                          </select>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded ${
                              t.entryType === "adjustment"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : t.entryType === "expense_refund"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-white/5"
                            }`}
                          >
                            {t.entryType.replace("_", " ")}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        {isEditing ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder="Note..."
                              className="w-full px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] text-xs"
                            />
                            <select
                              value={editCategoryId}
                              onChange={(e) => setEditCategoryId(e.target.value)}
                              className="w-full px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] text-xs"
                            >
                              <option value="">No Category</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.kind})
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <>
                            <div className="font-medium">{t.note || cat || "—"}</div>
                            {cat && t.note && <div className="text-[var(--muted)]">{cat}</div>}
                          </>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--muted)]">
                        {src && dst ? `${src} → ${dst}` : src || dst || "—"}
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-right font-mono ${
                          t.entryType === "salary_credit"
                            ? "text-emerald-400"
                            : t.entryType === "adjustment"
                            ? "text-cyan-400"
                            : t.entryType === "expense"
                            ? "text-rose-400"
                            : "text-blue-400"
                        }`}
                      >
                        {fmtNative(t.amountMinor, t.currency)}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                        {isEditing ? (
                          <>
                            <button
                              onClick={() => saveEdit(t)}
                              disabled={savingEdit}
                              className="text-emerald-400 hover:underline disabled:opacity-50"
                            >
                              {savingEdit ? "Saving..." : "Save"}
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              className="text-[var(--muted)] hover:text-white"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => startEdit(t)}
                              className="text-blue-400 hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => handleDelete(t.id)}
                              className="text-red-400 hover:underline"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {visibleRows.length > 0 && (
              <tfoot className="border-t-2 border-[var(--border)] bg-white/[0.02] font-semibold">
                <tr>
                  <td colSpan={3} className="py-2.5 pr-3">
                    Total ({visibleRows.length} {visibleRows.length === 1 ? "entry" : "entries"})
                  </td>
                  <td className="py-2.5 pr-3 text-[var(--muted)] font-normal">
                    {isMixedAllMode
                      ? `In: +${fmtNative(filteredInrCredits, "INR")} | Out: -${fmtNative(filteredInrDebits, "INR")}`
                      : "Filtered INR sum"}
                  </td>
                  <td
                    className={`py-2.5 pr-3 text-right font-mono ${
                      isMixedAllMode
                        ? filteredSingleModeTotal >= 0
                          ? "text-emerald-400"
                          : "text-rose-400"
                        : entryType === "salary_credit"
                        ? "text-emerald-400"
                        : entryType === "expense" || categoryFilter !== "all"
                        ? "text-rose-400"
                        : "text-blue-400"
                    }`}
                  >
                    {isMixedAllMode && filteredSingleModeTotal > 0 ? "+" : ""}
                    {fmtNative(filteredSingleModeTotal, "INR")}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <QuickEntryModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={() => {
          load();
          window.dispatchEvent(new CustomEvent("finledger:refresh"));
        }}
      />

      <SmsBatchModal
        open={smsModalOpen}
        onClose={() => setSmsModalOpen(false)}
        onSaved={() => {
          load();
          window.dispatchEvent(new CustomEvent("finledger:refresh"));
        }}
      />
    </div>
  );
}
