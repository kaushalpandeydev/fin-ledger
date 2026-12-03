"use client";

import { useEffect, useState } from "react";
import { apiFetch, fmtInr, fmtNative, usePrivacyMask } from "@/lib/client-api";
import type {
  CompareMode,
  PastAggregateStat,
  ReportMode,
  ReportScope,
  ReportsResponse,
} from "@/services/reports.service";

function pctDelta(primary: number, compare: number | null): string | null {
  if (compare === null) return null;
  if (compare === 0) return primary > 0 ? "+100%" : "0%";
  const diff = ((primary - compare) / Math.abs(compare)) * 100;
  const rounded = Math.round(diff * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

function DeltaBadge({
  primary,
  compare,
  invertGood = false,
}: {
  primary: number;
  compare: number | null;
  invertGood?: boolean;
}) {
  const label = pctDelta(primary, compare);
  if (!label || compare === null) return null;
  const up = primary >= compare;
  const isGood = invertGood ? !up : up;
  return (
    <span
      className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
        primary === compare
          ? "bg-white/10 text-[var(--muted)]"
          : isGood
          ? "bg-emerald-500/15 text-emerald-400"
          : "bg-rose-500/15 text-rose-400"
      }`}
    >
      {label}
    </span>
  );
}

export default function ReportsPage() {
  usePrivacyMask();
  const today = new Date();
  const defaultMonth = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}`;
  const prevMonthDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const defaultPrevMonth = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, "0")}`;

  const [mode, setMode] = useState<ReportMode>("month");
  const [month, setMonth] = useState(defaultMonth);
  const [fromDate, setFromDate] = useState(`${defaultMonth}-01`);
  const [toDate, setToDate] = useState(today.toISOString().slice(0, 10));
  const [investmentScope, setInvestmentScope] = useState<ReportScope>("filtered");
  const [expenseScope, setExpenseScope] = useState<ReportScope>("filtered");
  const [compareMode, setCompareMode] = useState<CompareMode>("none");
  const [compareMonth, setCompareMonth] = useState(defaultPrevMonth);
  const [pastAggregateStat, setPastAggregateStat] = useState<PastAggregateStat>("avg");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");

  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      qs.set("mode", mode);
      if (mode === "month") qs.set("month", month);
      if (mode === "range") {
        if (fromDate) qs.set("fromDate", fromDate);
        if (toDate) qs.set("toDate", toDate);
      }
      qs.set("investmentScope", investmentScope);
      qs.set("expenseScope", expenseScope);
      qs.set("compareMode", compareMode);
      if (compareMode === "month" && compareMonth) qs.set("compareMonth", compareMonth);
      if (compareMode === "past_aggregate") qs.set("pastAggregateStat", pastAggregateStat);
      if (selectedCategoryId) qs.set("expenseCategoryId", selectedCategoryId);

      const res = await apiFetch<{ report: ReportsResponse }>(`/api/reports?${qs.toString()}`);
      setData(res.report);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load reports");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("finledger:refresh", onRefresh);
    return () => window.removeEventListener("finledger:refresh", onRefresh);
  }, [
    mode,
    month,
    fromDate,
    toDate,
    investmentScope,
    expenseScope,
    compareMode,
    compareMonth,
    pastAggregateStat,
    selectedCategoryId,
  ]);

  if (error) return <div className="text-xs text-red-400">{error}</div>;
  if (!data && loading) return <div className="text-xs text-[var(--muted)]">Loading reports...</div>;
  if (!data) return null;

  const { periodCashflow, allTimeTotals, investmentBreakdown, expenseBreakdown, selectedExpenseRecords } = data;
  const p = periodCashflow.primary;
  const c = periodCashflow.compare;

  const periodMax = Math.max(
    1,
    p.incomeMinor,
    p.expenseMinor,
    p.savingMinor,
    c ? c.incomeMinor : 0,
    c ? c.expenseMinor : 0,
    c ? c.savingMinor : 0
  );

  const allTimeMax = Math.max(1, allTimeTotals.incomeMinor, allTimeTotals.expenseMinor, allTimeTotals.savingMinor);
  const invMax = Math.max(
    1,
    ...investmentBreakdown.flatMap((b) => [b.primaryMinor, b.compareMinor ?? 0])
  );
  const expMax = Math.max(
    1,
    ...expenseBreakdown.flatMap((b) => [b.primaryMinor, b.compareMinor ?? 0])
  );

  const cashflowMetrics = [
    {
      key: "income",
      label: "Income",
      primary: p.incomeMinor,
      compare: c ? c.incomeMinor : null,
      barClass: "bg-blue-500",
      invertGood: false,
    },
    {
      key: "expense",
      label: "Expense",
      primary: p.expenseMinor,
      compare: c ? c.expenseMinor : null,
      barClass: "bg-rose-500",
      invertGood: true,
    },
    {
      key: "saving",
      label: "Saving & Invested",
      primary: p.savingMinor,
      compare: c ? c.savingMinor : null,
      barClass: "bg-emerald-500",
      invertGood: false,
    },
  ];

  const selectedExpenseMeta = expenseBreakdown.find((e) => e.categoryId === selectedCategoryId);

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Reports &amp; Charts</h1>
            <p className="text-xs text-[var(--muted)]">
              Period analytics, investment split, expense drill-down &amp; comparisons (1 USD = ₹
              {(data.usdInrRateMinor / 100).toFixed(2)})
            </p>
          </div>
          {loading && <span className="text-xs text-[var(--muted)]">Updating...</span>}
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--card)] border border-[var(--border)] flex flex-wrap items-end gap-4 text-xs">
          {/* Mode selector */}
          <div className="space-y-1">
            <label className="block text-[var(--muted)]">Timeframe</label>
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
              {(
                [
                  { id: "month", label: "Month" },
                  { id: "range", label: "Date Range" },
                  { id: "all", label: "Full Data" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`px-2.5 py-1 rounded ${
                    mode === opt.id ? "bg-[var(--primary)] text-white font-medium" : "text-[var(--muted)] hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Month or Date Range Inputs */}
          {mode === "month" && (
            <div className="space-y-1">
              <label className="block text-[var(--muted)]">Select Month</label>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
              />
            </div>
          )}

          {mode === "range" && (
            <>
              <div className="space-y-1">
                <label className="block text-[var(--muted)]">From</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--muted)]">To</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
                />
              </div>
            </>
          )}

          {/* Compare Controls */}
          <div className="space-y-1">
            <label className="block text-[var(--muted)]">Compare With</label>
            <select
              value={compareMode}
              onChange={(e) => setCompareMode(e.target.value as CompareMode)}
              className="px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            >
              <option value="none">No Comparison</option>
              <option value="previous" disabled={mode === "all"}>
                Previous Period / Last Month
              </option>
              <option value="month">Specific Month</option>
              <option value="past_aggregate" disabled={mode === "all"}>
                All Past Aggregate
              </option>
            </select>
          </div>

          {compareMode === "month" && (
            <div className="space-y-1">
              <label className="block text-[var(--muted)]">Compare Month</label>
              <input
                type="month"
                value={compareMonth}
                onChange={(e) => setCompareMonth(e.target.value)}
                className="px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
              />
            </div>
          )}

          {compareMode === "past_aggregate" && mode !== "all" && (
            <div className="space-y-1">
              <label className="block text-[var(--muted)]">Aggregate Basis</label>
              <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
                <button
                  type="button"
                  onClick={() => setPastAggregateStat("avg")}
                  className={`px-2.5 py-1 rounded ${
                    pastAggregateStat === "avg" ? "bg-amber-500/20 text-amber-300 font-medium" : "text-[var(--muted)]"
                  }`}
                >
                  Monthly Avg
                </button>
                <button
                  type="button"
                  onClick={() => setPastAggregateStat("total")}
                  className={`px-2.5 py-1 rounded ${
                    pastAggregateStat === "total" ? "bg-amber-500/20 text-amber-300 font-medium" : "text-[var(--muted)]"
                  }`}
                >
                  Cumulative Total
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 1: Period Cashflow + All-Time Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Period Income / Expense / Saving */}
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">
                Cashflow — {data.periodLabel}
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Income vs Expense vs Saving (all banks, FDs, RDs &amp; investments)
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
                {data.periodLabel}
              </span>
              {data.compareLabel && (
                <span className="flex items-center gap-1.5 text-amber-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-400/70 border border-amber-300" />
                  {data.compareLabel}
                </span>
              )}
            </div>
          </div>

          <div className="h-48 flex items-end justify-around gap-4 pt-4 px-2 border-b border-[var(--border)]">
            {cashflowMetrics.map((m) => (
              <div key={m.key} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="w-full flex items-end justify-center gap-1.5 h-36">
                  <div
                    className={`w-7 sm:w-9 rounded-t ${m.barClass} transition-all`}
                    style={{ height: `${Math.max(4, Math.round((m.primary / periodMax) * 100))}%` }}
                    title={`${data.periodLabel} ${m.label}: ${fmtInr(m.primary)}`}
                  />
                  {m.compare !== null && (
                    <div
                      className="w-7 sm:w-9 rounded-t bg-amber-400/50 border border-amber-300/60 transition-all"
                      style={{ height: `${Math.max(4, Math.round((m.compare / periodMax) * 100))}%` }}
                      title={`${data.compareLabel} ${m.label}: ${fmtInr(m.compare)}`}
                    />
                  )}
                </div>
                <span className="text-xs text-[var(--muted)] pb-1">{m.label}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            {cashflowMetrics.map((m) => (
              <div key={m.key} className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--muted)]">{m.label}</span>
                  <DeltaBadge primary={m.primary} compare={m.compare} invertGood={m.invertGood} />
                </div>
                <div className="font-mono font-semibold tabular-nums">{fmtInr(m.primary)}</div>
                {m.compare !== null && (
                  <div className="text-[11px] font-mono text-amber-300/90 tabular-nums">
                    vs {fmtInr(m.compare)}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="text-xs text-[var(--muted)] flex justify-between">
            <span>Savings Rate: <strong className="text-emerald-400">{p.savingsRatePct}%</strong></span>
            {c && (
              <span>
                Compare Savings Rate: <strong className="text-amber-300">{c.savingsRatePct}%</strong>
              </span>
            )}
          </div>
        </div>

        {/* Chart 2: All-Time Totals (No Date Range) */}
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">All-Time Totals</h2>
              <p className="text-xs text-[var(--muted)]">
                Full historical summary across all recorded transactions (unfiltered)
              </p>
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-[var(--muted)]">
              No Date Range
            </span>
          </div>

          <div className="h-48 flex items-end justify-around gap-4 pt-4 px-2 border-b border-[var(--border)]">
            {[
              { label: "Total Income", value: allTimeTotals.incomeMinor, color: "bg-blue-500" },
              { label: "Total Spent", value: allTimeTotals.expenseMinor, color: "bg-rose-500" },
              { label: "Total Saving", value: allTimeTotals.savingMinor, color: "bg-emerald-500" },
            ].map((item) => (
              <div key={item.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="text-[11px] font-mono tabular-nums text-[var(--text)]">
                  {fmtInr(item.value)}
                </div>
                <div className="w-full flex items-end justify-center h-32">
                  <div
                    className={`w-10 sm:w-12 rounded-t ${item.color}`}
                    style={{ height: `${Math.max(4, Math.round((item.value / allTimeMax) * 100))}%` }}
                    title={`${item.label}: ${fmtInr(item.value)}`}
                  />
                </div>
                <span className="text-xs text-[var(--muted)] pb-1">{item.label}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
              <div className="text-[var(--muted)]">Total Income</div>
              <div className="font-mono font-semibold text-blue-400 tabular-nums mt-0.5">
                {fmtInr(allTimeTotals.incomeMinor)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
              <div className="text-[var(--muted)]">Total Spent</div>
              <div className="font-mono font-semibold text-rose-400 tabular-nums mt-0.5">
                {fmtInr(allTimeTotals.expenseMinor)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
              <div className="text-[var(--muted)]">Total Saving</div>
              <div className="font-mono font-semibold text-emerald-400 tabular-nums mt-0.5">
                {fmtInr(allTimeTotals.savingMinor)}
              </div>
            </div>
          </div>
          <div className="text-xs text-[var(--muted)]">
            Overall Savings Rate: <strong className="text-emerald-400">{allTimeTotals.savingsRatePct}%</strong>
          </div>
        </div>
      </div>

      {/* Row 2: Investment & Saving Detail Chart */}
      <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Investment &amp; Saving Breakdown</h2>
            <p className="text-xs text-[var(--muted)]">
              Detailed allocation across Mutual Funds, Indian Equity, US &amp; RSUs, Bank Savings, RD &amp; FD/PPF
            </p>
          </div>
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setInvestmentScope("filtered")}
              className={`px-2.5 py-1 rounded ${
                investmentScope === "filtered" ? "bg-[var(--primary)] text-white font-medium" : "text-[var(--muted)]"
              }`}
            >
              Selected Range ({data.periodLabel})
            </button>
            <button
              type="button"
              onClick={() => setInvestmentScope("all")}
              className={`px-2.5 py-1 rounded ${
                investmentScope === "all" ? "bg-[var(--primary)] text-white font-medium" : "text-[var(--muted)]"
              }`}
            >
              Full Data
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {investmentBreakdown.map((item) => {
            const pWidth = Math.round((item.primaryMinor / invMax) * 100);
            const cWidth =
              item.compareMinor !== null ? Math.round((item.compareMinor / invMax) * 100) : null;
            return (
              <div key={item.key} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">{item.label}</span>
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <span>{fmtInr(item.primaryMinor)}</span>
                    {item.compareMinor !== null && (
                      <>
                        <span className="text-amber-300/90">vs {fmtInr(item.compareMinor)}</span>
                        <DeltaBadge primary={item.primaryMinor} compare={item.compareMinor} />
                      </>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="h-2.5 w-full rounded bg-[var(--bg)] overflow-hidden">
                    <div
                      className="h-full rounded bg-indigo-500 transition-all"
                      style={{ width: `${item.primaryMinor > 0 ? Math.max(2, pWidth) : 0}%` }}
                    />
                  </div>
                  {cWidth !== null && (
                    <div className="h-2 w-full rounded bg-[var(--bg)] overflow-hidden">
                      <div
                        className="h-full rounded bg-amber-400/70 transition-all"
                        style={{ width: `${(item.compareMinor ?? 0) > 0 ? Math.max(2, cWidth) : 0}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Row 3: Expense Breakdown + Drill-down */}
      <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Expense Breakdown by Category</h2>
            <p className="text-xs text-[var(--muted)]">
              Click any category bar to inspect all matching expense records
            </p>
          </div>
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setExpenseScope("filtered")}
              className={`px-2.5 py-1 rounded ${
                expenseScope === "filtered" ? "bg-[var(--primary)] text-white font-medium" : "text-[var(--muted)]"
              }`}
            >
              Selected Range ({data.periodLabel})
            </button>
            <button
              type="button"
              onClick={() => setExpenseScope("all")}
              className={`px-2.5 py-1 rounded ${
                expenseScope === "all" ? "bg-[var(--primary)] text-white font-medium" : "text-[var(--muted)]"
              }`}
            >
              Full Data
            </button>
          </div>
        </div>

        {expenseBreakdown.length === 0 ? (
          <div className="text-xs text-[var(--muted)] py-4">
            No expenses recorded for this period.
          </div>
        ) : (
          <div className="space-y-2.5">
            {expenseBreakdown.map((item) => {
              const selected = selectedCategoryId === item.categoryId;
              const pWidth = Math.round((item.primaryMinor / expMax) * 100);
              const cWidth =
                item.compareMinor !== null ? Math.round((item.compareMinor / expMax) * 100) : null;
              return (
                <button
                  key={item.categoryId}
                  type="button"
                  onClick={() =>
                    setSelectedCategoryId((prev) => (prev === item.categoryId ? "" : item.categoryId))
                  }
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors space-y-1.5 ${
                    selected
                      ? "bg-rose-500/10 border-rose-500/60"
                      : "bg-[var(--bg)] border-[var(--border)] hover:border-white/25"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{item.categoryName}</span>
                      <span className="text-[11px] text-[var(--muted)]">({item.count} txns)</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span>{fmtInr(item.primaryMinor)}</span>
                      {item.compareMinor !== null && (
                        <>
                          <span className="text-amber-300/90">vs {fmtInr(item.compareMinor)}</span>
                          <DeltaBadge primary={item.primaryMinor} compare={item.compareMinor} invertGood />
                        </>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2.5 w-full rounded bg-[var(--card)] overflow-hidden">
                      <div
                        className="h-full rounded bg-rose-500 transition-all"
                        style={{ width: `${item.primaryMinor > 0 ? Math.max(2, pWidth) : 0}%` }}
                      />
                    </div>
                    {cWidth !== null && (
                      <div className="h-2 w-full rounded bg-[var(--card)] overflow-hidden">
                        <div
                          className="h-full rounded bg-amber-400/70 transition-all"
                          style={{ width: `${(item.compareMinor ?? 0) > 0 ? Math.max(2, cWidth) : 0}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Drill-down records */}
        {selectedCategoryId && (
          <div className="pt-3 border-t border-[var(--border)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-semibold">
                  {selectedExpenseMeta?.categoryName ?? "Selected Category"}
                </span>{" "}
                <span className="text-[var(--muted)]">
                  — {selectedExpenseRecords.length} record(s) in{" "}
                  {expenseScope === "all" ? "Full Data" : data.periodLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCategoryId("")}
                className="text-xs text-[var(--muted)] hover:text-white underline"
              >
                Clear selection
              </button>
            </div>

            {selectedExpenseRecords.length === 0 ? (
              <div className="text-xs text-[var(--muted)]">No records found for this category in the active scope.</div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--bg)] text-[var(--muted)] text-left">
                    <tr>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium">Note</th>
                      <th className="py-2 px-3 font-medium">Account</th>
                      <th className="py-2 px-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {selectedExpenseRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-white/5">
                        <td className="py-2 px-3 font-mono whitespace-nowrap">{rec.occurredAt}</td>
                        <td className="py-2 px-3">{rec.note || <span className="text-[var(--muted)]">—</span>}</td>
                        <td className="py-2 px-3 text-[var(--muted)]">{rec.sourceAccountName || "—"}</td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            rec.entryType === "expense_refund" ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {rec.entryType === "expense_refund" ? "+" : ""}
                          {fmtNative(rec.amountMinor, rec.currency)}
                          {rec.entryType === "expense_refund" && (
                            <span className="text-[10px] ml-1 px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                              Refund
                            </span>
                          )}
                          {rec.currency !== "INR" && (
                            <span className="text-[11px] text-[var(--muted)] ml-1">
                              ({fmtInr(rec.amountInrMinor)})
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
