"use client";

import { useEffect, useState } from "react";
import { apiFetch, fmtInr, fmtNative, usePrivacyMask } from "@/lib/client-api";
import type { AccountDto } from "@/components/QuickEntryModal";

type AssetClass = "mutual_fund" | "indian_stock" | "us_stock" | "company_rsu";

type HoldingRow = {
  id: string;
  assetClass: AssetClass;
  symbol: string;
  name: string;
  platform: string;
  currency: "INR" | "USD";
  valuationMode: "amount" | "units";
  investedAmountMinor: number;
  currentValueMinor: number | null;
  hasMarketValue: boolean;
  costNativeMinor: number;
  costInrMinor: number;
  currentNativeMinor: number | null;
  currentInrMinor: number | null;
  effectiveInrMinor: number;
  pnlInrMinor: number | null;
  pnlPct: number | null;
};

type ContributionRow = {
  id: string;
  contributionType: "sip" | "lumpsum";
  amountMinor: number;
  currency: "INR" | "USD";
  occurredAt: string;
  sourceAccountId: string | null;
  note: string;
};

const ASSET_CLASSES = [
  ["all", "All Holdings"],
  ["mutual_fund", "Mutual Funds"],
  ["indian_stock", "Indian Stocks"],
  ["us_stock", "US Stocks (INDmoney)"],
  ["company_rsu", "Company RSUs"],
] as const;

export default function InvestmentsPage() {
  usePrivacyMask();
  const [holdings, setHoldings] = useState<HoldingRow[]>([]);
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [modalOpen, setModalOpen] = useState(false);

  const [assetClass, setAssetClass] = useState<AssetClass>("mutual_fund");
  const [isNewAsset, setIsNewAsset] = useState(true);
  const [selectedHoldingId, setSelectedHoldingId] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [platform, setPlatform] = useState("");
  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  const [investmentAmount, setInvestmentAmount] = useState("");
  const [contributionType, setContributionType] = useState<"sip" | "lumpsum">("sip");
  const [occurredAt, setOccurredAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [sourceAccountId, setSourceAccountId] = useState("");
  const [note, setNote] = useState("");

  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [historyHolding, setHistoryHolding] = useState<HoldingRow | null>(null);
  const [contributions, setContributions] = useState<ContributionRow[]>([]);
  const [error, setError] = useState("");

  async function load() {
    try {
      const [hRes, aRes] = await Promise.all([
        apiFetch<{ holdings: HoldingRow[] }>("/api/holdings"),
        apiFetch<{ accounts: AccountDto[] }>("/api/accounts"),
      ]);
      setHoldings(hRes.holdings);
      setAccounts(aRes.accounts);
      const nextDrafts: Record<string, string> = {};
      for (const h of hRes.holdings) {
        nextDrafts[h.id] =
          h.currentNativeMinor !== null ? String(h.currentNativeMinor / 100) : "";
      }
      setDraftValues(nextDrafts);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load investments");
    }
  }

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("finledger:refresh", onRefresh);
    return () => window.removeEventListener("finledger:refresh", onRefresh);
  }, []);

  function openAddModal() {
    setError("");
    setInvestmentAmount("");
    setName("");
    setSymbol("");
    setPlatform("");
    setNote("");
    setSourceAccountId("");
    setOccurredAt(new Date().toISOString().slice(0, 10));
    const bucketHoldings = holdings.filter((h) => h.assetClass === assetClass);
    if (bucketHoldings.length > 0) {
      setIsNewAsset(false);
      setSelectedHoldingId(bucketHoldings[0].id);
    } else if (holdings.length > 0) {
      setIsNewAsset(false);
      setAssetClass(holdings[0].assetClass);
      setSelectedHoldingId(holdings[0].id);
    } else {
      setIsNewAsset(true);
      setSelectedHoldingId("");
    }
    setModalOpen(true);
  }

  function handleBucketChange(next: AssetClass) {
    setAssetClass(next);
    setCurrency(next === "us_stock" || next === "company_rsu" ? "USD" : "INR");
    const bucketHoldings = holdings.filter((h) => h.assetClass === next);
    if (bucketHoldings.length > 0 && !isNewAsset) {
      setSelectedHoldingId(bucketHoldings[0].id);
    } else if (bucketHoldings.length === 0) {
      setIsNewAsset(true);
      setSelectedHoldingId("");
    }
  }

  async function handleSubmitModal(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const amt = Number(investmentAmount);
    if (!Number.isFinite(amt) || (isNewAsset ? amt < 0 : amt <= 0)) {
      setError("Enter a valid investment amount");
      return;
    }

    try {
      if (isNewAsset) {
        await apiFetch("/api/holdings", {
          method: "POST",
          body: JSON.stringify({
            assetClass,
            name: name.trim(),
            symbol: symbol.trim(),
            platform: platform.trim(),
            currency,
            valuationMode: "amount",
            investedAmount: amt,
            currentValue: null,
            sourceAccountId: sourceAccountId || null,
            occurredAt: sourceAccountId ? occurredAt : undefined,
          }),
        });
      } else {
        if (!selectedHoldingId) {
          setError("Select an asset from the dropdown");
          return;
        }
        await apiFetch(`/api/holdings/${selectedHoldingId}/contributions`, {
          method: "POST",
          body: JSON.stringify({
            contributionType,
            amount: amt,
            occurredAt,
            sourceAccountId: sourceAccountId || null,
            note: note.trim(),
          }),
        });
      }
      setModalOpen(false);
      await load();
      window.dispatchEvent(new CustomEvent("finledger:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save investment");
    }
  }

  async function saveInlineMarketValue(h: HoldingRow) {
    setError("");
    const raw = (draftValues[h.id] ?? "").trim();
    const parsed = raw === "" ? null : Number(raw);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      setError("Market price must be 0 or greater");
      return;
    }

    setSavingRowId(h.id);
    try {
      await apiFetch(`/api/holdings/${h.id}`, {
        method: "PATCH",
        body: JSON.stringify({ currentValue: parsed }),
      });
      await load();
      window.dispatchEvent(new CustomEvent("finledger:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update market price");
    } finally {
      setSavingRowId(null);
    }
  }

  async function openHistory(h: HoldingRow) {
    setError("");
    setHistoryHolding(h);
    try {
      const res = await apiFetch<{ contributions: ContributionRow[] }>(
        `/api/holdings/${h.id}/contributions`
      );
      setContributions(res.contributions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load history");
    }
  }

  async function handleDeleteContribution(contributionId: string) {
    if (!historyHolding) return;
    await apiFetch(`/api/holdings/contributions/${contributionId}`, { method: "DELETE" });
    await openHistory(historyHolding);
    await load();
    window.dispatchEvent(new CustomEvent("finledger:refresh"));
  }

  async function handleDeleteHolding(id: string) {
    await apiFetch(`/api/holdings/${id}`, { method: "DELETE" });
    load();
    window.dispatchEvent(new CustomEvent("finledger:refresh"));
  }

  const visible = filter === "all" ? holdings : holdings.filter((h) => h.assetClass === filter);
  const totalCost = visible.reduce((s, h) => s + h.costInrMinor, 0);
  const totalMarketValue = visible.reduce((s, h) => s + h.effectiveInrMinor, 0);
  const anyPriced = visible.some((h) => h.hasMarketValue);
  const totalPnl = totalMarketValue - totalCost;
  const totalPnlPct = totalCost > 0 ? Math.round((totalPnl / totalCost) * 1000) / 10 : 0;

  const bucketOptions = holdings.filter((h) => h.assetClass === assetClass);
  const bankAccounts = accounts.filter((a) =>
    ["bank_checking", "bank_savings", "cash"].includes(a.category)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Investment Portfolio</h1>
          <p className="text-xs text-[var(--muted)]">
            Add your invested amount, log SIP/Lumpsum installments, and update Current Market Price inline
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="px-3 py-1.5 rounded-md bg-[var(--primary)] text-white text-xs font-medium"
        >
          + Add Investment
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs">
        <div className="flex items-center gap-1.5">
          <span className="px-2.5 py-1 rounded-md bg-[var(--primary)] text-white font-medium">My Investments</span>
          <span className="px-2.5 py-1 rounded-md text-[var(--muted)] border border-dashed border-[var(--border)]">
            Shared Investments (Phase 2)
          </span>
          <span className="px-2.5 py-1 rounded-md text-[var(--muted)] border border-dashed border-[var(--border)]">
            Partner Investments (Phase 2)
          </span>
        </div>
        <span className="text-[var(--muted)]">Sharing tabs unlock in Phase 2</span>
      </div>

      {error && <div className="text-xs text-red-400">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Invested Amount (INR)</div>
          <div className="text-xl font-semibold font-mono">{fmtInr(totalCost)}</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Current Market Value (INR)</div>
          <div className="text-xl font-semibold font-mono">{fmtInr(totalMarketValue)}</div>
        </div>
        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
          <div className="text-xs text-[var(--muted)]">Profit / Loss</div>
          {anyPriced ? (
            <div className={`text-xl font-semibold font-mono ${totalPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
              {totalPnl >= 0 ? "+" : ""}
              {fmtInr(totalPnl)} ({totalPnlPct}%)
            </div>
          ) : (
            <div className="text-xl font-semibold font-mono text-[var(--muted)]">—</div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {ASSET_CLASSES.map(([val, label]) => (
          <button
            key={val}
            onClick={() => setFilter(val)}
            className={`px-3 py-1.5 rounded-full font-medium ${
              filter === val
                ? "bg-[var(--primary)] text-white"
                : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)]">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[var(--muted)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 pr-3 font-medium">Asset</th>
                <th className="py-2 pr-3 font-medium">Bucket</th>
                <th className="py-2 pr-3 font-medium">Platform</th>
                <th className="py-2 pr-3 text-right font-medium">Invested Amount</th>
                <th className="py-2 pr-3 font-medium">Current Market Price</th>
                <th className="py-2 pr-3 text-right font-medium">P&amp;L</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[var(--muted)]">
                    No investments yet. Click &ldquo;+ Add Investment&rdquo; to add your first holding.
                  </td>
                </tr>
              ) : (
                visible.map((h) => {
                  const savedDraft = h.currentNativeMinor !== null ? String(h.currentNativeMinor / 100) : "";
                  const dirty = (draftValues[h.id] ?? "") !== savedDraft;
                  return (
                    <tr key={h.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium">{h.name}</div>
                        {h.symbol && <div className="text-[var(--muted)]">{h.symbol}</div>}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="px-2 py-0.5 rounded bg-white/5">{h.assetClass.replace("_", " ")}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--muted)]">{h.platform || "—"}</td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        <div>{fmtNative(h.costNativeMinor, h.currency)}</div>
                        {h.currency === "USD" && (
                          <div className="text-[var(--muted)]">{fmtInr(h.costInrMinor)}</div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[var(--muted)]">{h.currency === "USD" ? "$" : "₹"}</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0"
                            value={draftValues[h.id] ?? ""}
                            onChange={(e) =>
                              setDraftValues((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                saveInlineMarketValue(h);
                              }
                            }}
                            className="w-28 px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
                          />
                          <button
                            type="button"
                            disabled={!dirty || savingRowId === h.id}
                            onClick={() => saveInlineMarketValue(h)}
                            className={`px-2 py-1 rounded text-xs font-medium ${
                              dirty
                                ? "bg-[var(--primary)] text-white"
                                : "border border-[var(--border)] text-[var(--muted)] opacity-50"
                            }`}
                          >
                            {savingRowId === h.id ? "..." : "Save"}
                          </button>
                        </div>
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-right font-mono ${
                          h.pnlInrMinor === null
                            ? "text-[var(--muted)]"
                            : h.pnlInrMinor >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {h.pnlInrMinor === null ? (
                          "—"
                        ) : (
                          <div>
                            {h.pnlInrMinor >= 0 ? "+" : ""}
                            {fmtInr(h.pnlInrMinor)}{" "}
                            {h.pnlPct !== null ? `(${h.pnlPct}%)` : ""}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                        <button onClick={() => openHistory(h)} className="text-blue-400 hover:underline">
                          History
                        </button>
                        <button onClick={() => handleDeleteHolding(h.id)} className="text-red-400 hover:underline">
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {visible.length > 0 && (
              <tfoot className="border-t-2 border-[var(--border)] bg-white/[0.02] font-semibold">
                <tr>
                  <td colSpan={3} className="py-2.5 pr-3">
                    Total ({visible.length} {visible.length === 1 ? "holding" : "holdings"})
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">{fmtInr(totalCost)}</td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--text)]">
                    Market: {fmtInr(totalMarketValue)}
                  </td>
                  <td
                    className={`py-2.5 pr-3 text-right font-mono ${
                      !anyPriced
                        ? "text-[var(--muted)]"
                        : totalPnl >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {anyPriced
                      ? `${totalPnl >= 0 ? "+" : ""}${fmtInr(totalPnl)} (${totalPnlPct}%)`
                      : "—"}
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
              <h3 className="text-sm font-semibold">
                {isNewAsset ? "Add New Investment" : "Add Installment (SIP / Lumpsum)"}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-xs text-[var(--muted)]">✕ Close</button>
            </div>

            <form onSubmit={handleSubmitModal} className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Bucket</span>
                <select
                  value={assetClass}
                  onChange={(e) => handleBucketChange(e.target.value as AssetClass)}
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  <option value="mutual_fund">Mutual Fund</option>
                  <option value="indian_stock">Indian Stock</option>
                  <option value="us_stock">US Stock (INDmoney)</option>
                  <option value="company_rsu">Company Stock (RSU)</option>
                </select>
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">Asset Name</span>
                  {holdings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !isNewAsset;
                        setIsNewAsset(next);
                        if (!next && bucketOptions.length > 0) {
                          setSelectedHoldingId(bucketOptions[0].id);
                        } else if (!next && holdings.length > 0) {
                          setAssetClass(holdings[0].assetClass);
                          setSelectedHoldingId(holdings[0].id);
                        }
                      }}
                      className="text-blue-400 hover:underline"
                    >
                      {isNewAsset ? "Choose Existing Asset" : "+ Add New Entry"}
                    </button>
                  )}
                </div>

                {isNewAsset ? (
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Parag Parikh Flexi Cap, TCS, VOO"
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                ) : (
                  <select
                    value={selectedHoldingId}
                    onChange={(e) => setSelectedHoldingId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  >
                    {(bucketOptions.length > 0 ? bucketOptions : holdings).map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} (Invested: {fmtNative(h.costNativeMinor, h.currency)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {isNewAsset ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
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
                    <label className="block space-y-1">
                      <span className="text-[var(--muted)]">Platform (Optional)</span>
                      <input
                        type="text"
                        value={platform}
                        onChange={(e) => setPlatform(e.target.value)}
                        placeholder="Zerodha, INDmoney..."
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[var(--muted)]">Symbol / Ticker (Optional)</span>
                    <input
                      type="text"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value)}
                      placeholder="e.g. VOO, TCS"
                      className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                    />
                  </label>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setContributionType("sip")}
                      className={`py-1.5 rounded border font-medium ${
                        contributionType === "sip"
                          ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                          : "border-[var(--border)] text-[var(--muted)]"
                      }`}
                    >
                      SIP (Monthly)
                    </button>
                    <button
                      type="button"
                      onClick={() => setContributionType("lumpsum")}
                      className={`py-1.5 rounded border font-medium ${
                        contributionType === "lumpsum"
                          ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                          : "border-[var(--border)] text-[var(--muted)]"
                      }`}
                    >
                      Lumpsum
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[var(--muted)]">Payment Date</span>
                      <input
                        type="date"
                        required
                        value={occurredAt}
                        onChange={(e) => setOccurredAt(e.target.value)}
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[var(--muted)]">Deduct From Bank (Optional)</span>
                      <select
                        value={sourceAccountId}
                        onChange={(e) => setSourceAccountId(e.target.value)}
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                      >
                        <option value="">None (Holding only)</option>
                        {bankAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </>
              )}

              <label className="block space-y-1">
                <span className="text-[var(--muted)]">
                  {isNewAsset ? "Total Investment Amount" : "Installment Investment Amount"}
                </span>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={investmentAmount}
                  onChange={(e) => setInvestmentAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
                />
              </label>

              {isNewAsset && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[var(--muted)]">Deduct From Bank (Optional)</span>
                    <select
                      value={sourceAccountId}
                      onChange={(e) => setSourceAccountId(e.target.value)}
                      className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                    >
                      <option value="">None (Already invested / Do not deduct)</option>
                      {bankAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {sourceAccountId && (
                    <label className="block space-y-1">
                      <span className="text-[var(--muted)]">Deduction Date</span>
                      <input
                        type="date"
                        required
                        value={occurredAt}
                        onChange={(e) => setOccurredAt(e.target.value)}
                        className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                      />
                    </label>
                  )}
                </div>
              )}

              {!isNewAsset && (
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Note (Optional)</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Dec monthly SIP"
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                </label>
              )}

              {error && <div className="text-red-400">{error}</div>}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3 py-1.5 rounded border border-[var(--border)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[var(--primary)] text-white font-medium"
                >
                  {isNewAsset ? "Save Investment" : "Add Installment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {historyHolding && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Installment History — {historyHolding.name}</h3>
              <button onClick={() => setHistoryHolding(null)} className="text-xs text-[var(--muted)]">✕ Close</button>
            </div>
            {contributions.length === 0 ? (
              <div className="text-xs text-[var(--muted)] py-4">No SIP or Lumpsum installments logged yet.</div>
            ) : (
              <div className="divide-y divide-[var(--border)] text-xs max-h-72 overflow-y-auto">
                {contributions.map((c) => {
                  const bankName = c.sourceAccountId
                    ? accounts.find((a) => a.id === c.sourceAccountId)?.name
                    : null;
                  return (
                    <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">
                          {c.contributionType.toUpperCase()} • {c.occurredAt}
                          {bankName ? ` • From ${bankName}` : ""}
                        </div>
                        {c.note && <div className="text-[var(--muted)]">{c.note}</div>}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-emerald-400">
                          +{fmtNative(c.amountMinor, c.currency)}
                        </span>
                        <button
                          onClick={() => handleDeleteContribution(c.id)}
                          className="text-red-400 hover:underline"
                        >
                          Undo
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
