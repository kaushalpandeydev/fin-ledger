"use client";

import { useEffect, useState } from "react";
import { apiFetch, fmtNative, usePrivacyMask } from "@/lib/client-api";

type AccountRow = {
  id: string;
  name: string;
  category: string;
  institution: string;
  currency: "INR" | "USD";
  balanceMinor: number;
  interestRateBps: number;
  maturityDate: string | null;
};

type AccountHistoryTx = {
  id: string;
  entryType: "expense" | "salary_credit" | "saving" | "transfer";
  amountMinor: number;
  currency: "INR" | "USD";
  occurredAt: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  note: string;
};

const CATEGORIES = [
  ["bank_checking", "Bank Account (Checking / Salary)"],
  ["bank_savings", "Bank Account (Savings)"],
  ["fixed_deposit", "Fixed Deposit (FD)"],
  ["recurring_deposit", "Recurring Deposit (RD)"],
  ["debt_mf", "Debt / Liquid Mutual Fund"],
  ["ppf_epf", "PPF / EPF"],
  ["credit_card", "Credit Card (Liability)"],
  ["brokerage", "Brokerage Cash"],
  ["cash", "Physical Cash"],
] as const;

export default function SavingsPage() {
  usePrivacyMask();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>("bank_savings");
  const [institution, setInstitution] = useState("");
  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  const [balance, setBalance] = useState("0");
  const [interestRatePct, setInterestRatePct] = useState("0");
  const [maturityDate, setMaturityDate] = useState("");
  const [historyAccount, setHistoryAccount] = useState<AccountRow | null>(null);
  const [historyTxs, setHistoryTxs] = useState<AccountHistoryTx[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const res = await apiFetch<{ accounts: AccountRow[] }>("/api/accounts");
      setAccounts(res.accounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load accounts");
    }
  }

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("finledger:refresh", onRefresh);
    return () => window.removeEventListener("finledger:refresh", onRefresh);
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/api/accounts", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          category,
          institution: institution.trim(),
          currency,
          balance: Number(balance),
          interestRatePct: Number(interestRatePct || 0),
          maturityDate: maturityDate || null,
        }),
      });
      setName("");
      setInstitution("");
      setBalance("0");
      setInterestRatePct("0");
      setMaturityDate("");
      setModalOpen(false);
      load();
      window.dispatchEvent(new CustomEvent("finledger:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account");
    }
  }

  async function handleArchive(id: string) {
    await apiFetch(`/api/accounts/${id}`, { method: "DELETE" });
    load();
    window.dispatchEvent(new CustomEvent("finledger:refresh"));
  }

  async function openHistory(acct: AccountRow) {
    setError("");
    setHistoryAccount(acct);
    setHistoryLoading(true);
    try {
      const res = await apiFetch<{ transactions: AccountHistoryTx[] }>(
        `/api/transactions?accountId=${acct.id}`
      );
      setHistoryTxs(res.transactions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load account history");
    } finally {
      setHistoryLoading(false);
    }
  }

  const liquidTotal = accounts
    .filter((a) => ["bank_checking", "bank_savings", "cash", "brokerage"].includes(a.category) && a.currency === "INR")
    .reduce((sum, a) => sum + a.balanceMinor, 0);

  const safeSavingsTotal = accounts
    .filter((a) => ["fixed_deposit", "recurring_deposit", "debt_mf", "ppf_epf"].includes(a.category) && a.currency === "INR")
    .reduce((sum, a) => sum + a.balanceMinor, 0);

  const liabilitiesTotal = accounts
    .filter((a) => (a.category === "credit_card" || a.balanceMinor < 0) && a.currency === "INR")
    .reduce((sum, a) => sum + Math.abs(a.balanceMinor), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">All Savings &amp; Bank Accounts</h1>
          <p className="text-xs text-[var(--muted)]">
            Manage Banks, FDs, RDs, Debt Mutual Funds, and PPF here — selectable when logging any Saving entry
          </p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="px-3 py-1.5 rounded-md bg-[var(--primary)] text-white text-xs font-medium"
        >
          + Add Bank / Saving Option
        </button>
      </div>

      {error && <div className="text-xs text-red-400">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Liquid Bank Cash (INR)</div>
          <div className="text-xl font-semibold font-mono">{fmtNative(liquidTotal, "INR")}</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Fixed &amp; Safe Savings (FD / RD / Debt MF / PPF)</div>
          <div className="text-xl font-semibold font-mono text-emerald-400">{fmtNative(safeSavingsTotal, "INR")}</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Credit Card Liability</div>
          <div className="text-xl font-semibold font-mono text-rose-400">-{fmtNative(liabilitiesTotal, "INR")}</div>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)]">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[var(--muted)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 pr-3 font-medium">Name</th>
                <th className="py-2 pr-3 font-medium">Type</th>
                <th className="py-2 pr-3 font-medium">Institution</th>
                <th className="py-2 pr-3 font-medium">Rate / Maturity</th>
                <th className="py-2 pr-3 text-right font-medium">Balance</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[var(--muted)]">
                    No accounts added yet. Click &ldquo;+ Add Bank / Saving Option&rdquo; to begin.
                  </td>
                </tr>
              ) : (
                accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-3 font-medium">{a.name}</td>
                    <td className="py-2.5 pr-3">
                      <span className="px-2 py-0.5 rounded bg-white/5">{a.category.replace("_", " ")}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--muted)]">{a.institution || "—"}</td>
                    <td className="py-2.5 pr-3 text-[var(--muted)]">
                      {a.interestRateBps > 0 ? `${(a.interestRateBps / 100).toFixed(2)}% p.a.` : "—"}
                      {a.maturityDate ? ` • Mat: ${a.maturityDate}` : ""}
                    </td>
                    <td className={`py-2.5 pr-3 text-right font-mono ${a.balanceMinor < 0 ? "text-rose-400" : ""}`}>
                      {fmtNative(a.balanceMinor, a.currency)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                      <button onClick={() => openHistory(a)} className="text-blue-400 hover:underline">
                        History
                      </button>
                      <button onClick={() => handleArchive(a.id)} className="text-red-400 hover:underline">
                        Remove
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {accounts.length > 0 && (
              <tfoot className="border-t-2 border-[var(--border)] bg-white/[0.02] font-semibold">
                <tr>
                  <td colSpan={4} className="py-2.5 pr-3">
                    Total ({accounts.length} {accounts.length === 1 ? "account" : "accounts"})
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {fmtNative(
                      accounts
                        .filter((a) => a.currency === "INR")
                        .reduce((sum, a) => sum + a.balanceMinor, 0),
                      "INR"
                    )}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Add Bank or Saving Instrument</h3>
              <button onClick={() => setModalOpen(false)} className="text-xs text-[var(--muted)]">✕ Close</button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Name</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. HDFC Salary, SBI RD, ICICI Liquid Debt MF"
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Type</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  {CATEGORIES.map(([val, label]) => (
                    <option key={val} value={val}>{label}</option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Institution</span>
                  <input
                    type="text"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="e.g. HDFC Bank"
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Currency</span>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as "INR" | "USD")}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Current Balance</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={balance}
                    onChange={(e) => setBalance(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Interest Rate (% p.a.)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={interestRatePct}
                    onChange={(e) => setInterestRatePct(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Maturity Date (Optional, for FD/RD)</span>
                <input
                  type="date"
                  value={maturityDate}
                  onChange={(e) => setMaturityDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 rounded border border-[var(--border)]">Cancel</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-[var(--primary)] text-white font-medium">Save Account</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {historyAccount && (() => {
        const acctMap = new Map(accounts.map((a) => [a.id, a.name]));
        const totalCredits = historyTxs
          .filter((t) => t.destinationAccountId === historyAccount.id && t.currency === historyAccount.currency)
          .reduce((s, t) => s + t.amountMinor, 0);
        const totalDebits = historyTxs
          .filter((t) => t.sourceAccountId === historyAccount.id && t.currency === historyAccount.currency)
          .reduce((s, t) => s + t.amountMinor, 0);

        return (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-xl rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Account History — {historyAccount.name}</h3>
                  <p className="text-xs text-[var(--muted)]">
                    All debit &amp; credit entries ({historyAccount.category.replace("_", " ")})
                  </p>
                </div>
                <button
                  onClick={() => setHistoryAccount(null)}
                  className="text-xs text-[var(--muted)] hover:text-white"
                >
                  ✕ Close
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  <div className="text-[var(--muted)]">Total Credits</div>
                  <div className="font-mono font-semibold text-emerald-400">
                    +{fmtNative(totalCredits, historyAccount.currency)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  <div className="text-[var(--muted)]">Total Debits</div>
                  <div className="font-mono font-semibold text-rose-400">
                    -{fmtNative(totalDebits, historyAccount.currency)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  <div className="text-[var(--muted)]">Current Balance</div>
                  <div className="font-mono font-semibold">
                    {fmtNative(historyAccount.balanceMinor, historyAccount.currency)}
                  </div>
                </div>
              </div>

              {historyLoading ? (
                <div className="text-xs text-[var(--muted)] py-6 text-center">Loading transactions...</div>
              ) : historyTxs.length === 0 ? (
                <div className="text-xs text-[var(--muted)] py-6 text-center">
                  No debit or credit transactions recorded for this account yet.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)] text-xs max-h-80 overflow-y-auto pr-1">
                  {historyTxs.map((t) => {
                    const isCredit = t.destinationAccountId === historyAccount.id;
                    const counterpartyId = isCredit ? t.sourceAccountId : t.destinationAccountId;
                    const counterpartyName = counterpartyId ? acctMap.get(counterpartyId) : null;
                    return (
                      <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 rounded font-medium ${
                                isCredit
                                  ? "bg-emerald-500/10 text-emerald-400"
                                  : "bg-rose-500/10 text-rose-400"
                              }`}
                            >
                              {isCredit ? "CREDIT" : "DEBIT"}
                            </span>
                            <span className="font-mono text-[var(--muted)]">{t.occurredAt}</span>
                            <span className="text-[var(--muted)]">• {t.entryType.replace("_", " ")}</span>
                          </div>
                          <div className="mt-0.5 text-[var(--text)]">
                            {t.note || "—"}
                            {counterpartyName
                              ? ` (${isCredit ? "from" : "to"} ${counterpartyName})`
                              : ""}
                          </div>
                        </div>
                        <span
                          className={`font-mono font-semibold whitespace-nowrap ${
                            isCredit ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {isCredit ? "+" : "-"}
                          {fmtNative(t.amountMinor, t.currency)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
