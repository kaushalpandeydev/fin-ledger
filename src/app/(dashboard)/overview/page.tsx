"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, fmtInr, fmtNative, usePrivacyMask } from "@/lib/client-api";

type OverviewResponse = {
  overview: {
    currentMonth: string;
    usdInrRateMinor: number;
    netWorthMinor: number;
    monthlyIncomeMinor: number;
    monthlyExpenseMinor: number;
    monthlySavedMinor: number;
    savingsRatePct: number;
    wealthBreakdown: {
      indianInvestmentsMinor: number;
      usAndRsuMinor: number;
      fixedSavingsMinor: number;
      bankCashMinor: number;
      liabilitiesMinor: number;
    };
    cashflowSeries: Array<{
      month: string;
      incomeMinor: number;
      expenseMinor: number;
      savedMinor: number;
    }>;
    recentTransactions: Array<{
      id: string;
      entryType: string;
      amountMinor: number;
      currency: string;
      occurredAt: string;
      note: string;
      categoryName: string | null;
      sourceAccountName: string | null;
      destinationAccountName: string | null;
    }>;
    goals: Array<{
      id: string;
      name: string;
      targetInrMinor: number;
      currentInrMinor: number;
      progressPct: number;
      links: Array<{ name: string }>;
    }>;
  };
};

export default function OverviewPage() {
  usePrivacyMask();
  const [data, setData] = useState<OverviewResponse["overview"] | null>(null);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [error, setError] = useState("");

  async function load() {
    try {
      const res = await apiFetch<OverviewResponse>(`/api/overview?month=${month}`);
      setData(res.overview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load overview");
    }
  }

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("finledger:refresh", onRefresh);
    return () => window.removeEventListener("finledger:refresh", onRefresh);
  }, [month]);

  if (error) return <div className="text-xs text-red-400">{error}</div>;
  if (!data) return <div className="text-xs text-[var(--muted)]">Loading overview...</div>;

  const maxBar = Math.max(
    1,
    ...data.cashflowSeries.flatMap((m) => [m.incomeMinor, m.expenseMinor, m.savedMinor])
  );

  const wb = data.wealthBreakdown;
  const totalAssets = Math.max(
    1,
    wb.indianInvestmentsMinor + wb.usAndRsuMinor + wb.fixedSavingsMinor + wb.bankCashMinor
  );
  const pct = (v: number) => Math.round((v / totalAssets) * 100);
  const circumference = 289;
  const s1 = (pct(wb.indianInvestmentsMinor) / 100) * circumference;
  const s2 = (pct(wb.usAndRsuMinor) / 100) * circumference;
  const s3 = (pct(wb.fixedSavingsMinor) / 100) * circumference;
  const s4 = Math.max(0, circumference - s1 - s2 - s3);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Overview</h1>
          <p className="text-xs text-[var(--muted)]">
            Consolidated INR view (1 USD = ₹{(data.usdInrRateMinor / 100).toFixed(2)})
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)]"
          />
          <Link
            href="/settings"
            className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] hover:bg-white/5"
          >
            Export Report
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Net Worth</div>
          <div className="text-xl font-semibold font-mono tabular-nums">{fmtInr(data.netWorthMinor)}</div>
          <div className="text-xs text-[var(--muted)]">Assets minus liabilities</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Income ({data.currentMonth})</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-emerald-400">
            {fmtInr(data.monthlyIncomeMinor)}
          </div>
          <div className="text-xs text-[var(--muted)]">Salary Credits</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">True Expenses ({data.currentMonth})</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-rose-400">
            {fmtInr(data.monthlyExpenseMinor)}
          </div>
          <div className="text-xs text-[var(--muted)]">Excludes transfers &amp; savings</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Saved / Invested</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-blue-400">
            {fmtInr(data.monthlySavedMinor)}
          </div>
          <div className="text-xs text-emerald-400">{data.savingsRatePct}% savings rate</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">6-Month Cashflow</h2>
              <p className="text-xs text-[var(--muted)]">Income vs Expense vs Saved (by transaction date)</p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />Income</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />Expense</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />Saved</span>
            </div>
          </div>

          <div className="h-44 flex items-end justify-between gap-2 pt-4 px-2 border-b border-[var(--border)]">
            {data.cashflowSeries.map((m) => (
              <div key={m.month} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="w-full flex items-end justify-center gap-1 h-32">
                  <div
                    className="w-3 sm:w-4 rounded-t bg-blue-500"
                    style={{ height: `${Math.max(4, Math.round((m.incomeMinor / maxBar) * 100))}%` }}
                    title={`Income: ${fmtInr(m.incomeMinor)}`}
                  />
                  <div
                    className="w-3 sm:w-4 rounded-t bg-rose-500"
                    style={{ height: `${Math.max(4, Math.round((m.expenseMinor / maxBar) * 100))}%` }}
                    title={`Expense: ${fmtInr(m.expenseMinor)}`}
                  />
                  <div
                    className="w-3 sm:w-4 rounded-t bg-emerald-500"
                    style={{ height: `${Math.max(4, Math.round((m.savedMinor / maxBar) * 100))}%` }}
                    title={`Saved: ${fmtInr(m.savedMinor)}`}
                  />
                </div>
                <span className="text-xs text-[var(--muted)] pb-1">{m.month.slice(5)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Wealth Breakdown</h2>
            <p className="text-xs text-[var(--muted)]">Gross assets allocation</p>
          </div>
          <div className="flex items-center justify-center py-2">
            <svg viewBox="0 0 120 120" className="w-32 h-32 -rotate-90">
              <circle cx="60" cy="60" r="46" fill="none" stroke="#243047" strokeWidth="14" />
              <circle cx="60" cy="60" r="46" fill="none" stroke="#3b82f6" strokeWidth="14" strokeDasharray={`${s1} ${circumference}`} strokeDashoffset="0" />
              <circle cx="60" cy="60" r="46" fill="none" stroke="#f43f5e" strokeWidth="14" strokeDasharray={`${s2} ${circumference}`} strokeDashoffset={-s1} />
              <circle cx="60" cy="60" r="46" fill="none" stroke="#10b981" strokeWidth="14" strokeDasharray={`${s3} ${circumference}`} strokeDashoffset={-(s1 + s2)} />
              <circle cx="60" cy="60" r="46" fill="none" stroke="#a855f7" strokeWidth="14" strokeDasharray={`${s4} ${circumference}`} strokeDashoffset={-(s1 + s2 + s3)} />
            </svg>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-500" />Indian Stocks &amp; MFs</span><span className="font-mono">{pct(wb.indianInvestmentsMinor)}%</span></div>
            <div className="flex justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" />US Stocks &amp; RSUs</span><span className="font-mono">{pct(wb.usAndRsuMinor)}%</span></div>
            <div className="flex justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" />FD / RD / PPF / Debt MF</span><span className="font-mono">{pct(wb.fixedSavingsMinor)}%</span></div>
            <div className="flex justify-between"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-purple-500" />Bank Cash</span><span className="font-mono">{pct(wb.bankCashMinor)}%</span></div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent Ledger Entries</h2>
            <Link href="/expenses" className="text-xs text-blue-400 hover:underline">
              View all →
            </Link>
          </div>
          {data.recentTransactions.length === 0 ? (
            <div className="text-xs text-[var(--muted)] py-4">No transactions recorded yet.</div>
          ) : (
            <div className="divide-y divide-[var(--border)] text-xs">
              {data.recentTransactions.map((t) => (
                <div key={t.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{t.note || t.categoryName || t.entryType}</div>
                    <div className="text-[var(--muted)]">
                      {t.occurredAt} • {t.entryType.replace("_", " ")}
                      {t.sourceAccountName ? ` • ${t.sourceAccountName}` : ""}
                      {t.destinationAccountName ? ` → ${t.destinationAccountName}` : ""}
                    </div>
                  </div>
                  <span
                    className={`font-mono ${
                      t.entryType === "salary_credit"
                        ? "text-emerald-400"
                        : t.entryType === "expense"
                        ? "text-rose-400"
                        : "text-blue-400"
                    }`}
                  >
                    {fmtNative(t.amountMinor, t.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Goal Progress</h2>
            <Link href="/goals" className="text-xs text-blue-400 hover:underline">
              Manage goals →
            </Link>
          </div>
          {data.goals.length === 0 ? (
            <div className="text-xs text-[var(--muted)] py-4">No financial goals created yet.</div>
          ) : (
            <div className="space-y-3 text-xs">
              {data.goals.slice(0, 4).map((g) => (
                <div key={g.id} className="space-y-1.5">
                  <div className="flex justify-between font-medium">
                    <span>{g.name}</span>
                    <span className="font-mono">
                      {fmtInr(g.currentInrMinor)} / {fmtInr(g.targetInrMinor)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg)] overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${g.progressPct}%` }} />
                  </div>
                  <div className="text-[var(--muted)]">
                    {g.progressPct}% funded • Linked: {g.links.map((l) => l.name).join(", ") || "None"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
