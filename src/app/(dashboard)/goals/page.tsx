"use client";

import { useEffect, useState } from "react";
import { apiFetch, fmtInr, usePrivacyMask } from "@/lib/client-api";
import type { AccountDto } from "@/components/QuickEntryModal";

type HoldingOption = {
  id: string;
  symbol: string;
  name: string;
};

type GoalItem = {
  id: string;
  name: string;
  category: string;
  targetDate: string;
  targetInrMinor: number;
  currentInrMinor: number;
  shortfallInrMinor: number;
  monthlyRequiredInrMinor: number;
  progressPct: number;
  links: Array<{ id: string; name: string; allocationPct: number; allocatedInrMinor: number }>;
};

type SelectedLink = {
  key: string;
  targetType: "account" | "holding";
  id: string;
  allocationPct: number;
};

export default function GoalsPage() {
  usePrivacyMask();
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [holdings, setHoldings] = useState<HoldingOption[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Safety Net");
  const [targetAmount, setTargetAmount] = useState("");
  const [targetDate, setTargetDate] = useState("2027-12-31");
  const [selectedLinks, setSelectedLinks] = useState<SelectedLink[]>([]);
  const [error, setError] = useState("");

  async function load() {
    try {
      const [gRes, aRes, hRes] = await Promise.all([
        apiFetch<{ goals: GoalItem[] }>("/api/goals"),
        apiFetch<{ accounts: AccountDto[] }>("/api/accounts"),
        apiFetch<{ holdings: HoldingOption[] }>("/api/holdings"),
      ]);
      setGoals(gRes.goals);
      setAccounts(aRes.accounts);
      setHoldings(hRes.holdings);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load goals");
    }
  }

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("finledger:refresh", onRefresh);
    return () => window.removeEventListener("finledger:refresh", onRefresh);
  }, []);

  function toggleLink(targetType: "account" | "holding", id: string) {
    const key = `${targetType}:${id}`;
    setSelectedLinks((prev) =>
      prev.some((l) => l.key === key)
        ? prev.filter((l) => l.key !== key)
        : [...prev, { key, targetType, id, allocationPct: 100 }]
    );
  }

  function updatePct(key: string, pct: number) {
    setSelectedLinks((prev) =>
      prev.map((l) => (l.key === key ? { ...l, allocationPct: Math.max(1, Math.min(100, pct)) } : l))
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/api/goals", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          category,
          targetAmount: Number(targetAmount),
          currency: "INR",
          targetDate,
          links: selectedLinks.map((l) => ({
            targetType: l.targetType,
            accountId: l.targetType === "account" ? l.id : null,
            holdingId: l.targetType === "holding" ? l.id : null,
            allocationPct: l.allocationPct,
          })),
        }),
      });
      setName("");
      setTargetAmount("");
      setSelectedLinks([]);
      setModalOpen(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create goal");
    }
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/goals/${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Financial Goals</h1>
          <p className="text-xs text-[var(--muted)]">
            Track goals automatically by linking multiple Saving / Investment accounts (FD + Debt MF + RD, etc.)
          </p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="px-3 py-1.5 rounded-md bg-[var(--primary)] text-white text-xs font-medium"
        >
          + Create Goal
        </button>
      </div>

      {error && <div className="text-xs text-red-400">{error}</div>}

      {goals.length === 0 ? (
        <div className="p-6 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs text-[var(--muted)]">
          No goals yet. Create a goal like Emergency Fund and link your FD, RD, and Debt Mutual Fund accounts to track progress automatically.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {goals.map((g) => (
            <div key={g.id} className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <span className="px-2 py-0.5 rounded text-xs bg-white/5">{g.category}</span>
                  <h3 className="text-base font-semibold mt-1">{g.name}</h3>
                </div>
                <button onClick={() => handleDelete(g.id)} className="text-xs text-red-400 hover:underline">
                  Delete
                </button>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span>{fmtInr(g.currentInrMinor)}</span>
                  <span>Target: {fmtInr(g.targetInrMinor)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--bg)] overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${g.progressPct}%` }} />
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] space-y-1 text-xs">
                <div className="font-medium text-[var(--muted)]">Linked Sources (Auto-Summed):</div>
                {g.links.length === 0 ? (
                  <div className="text-[var(--muted)]">No linked accounts or holdings</div>
                ) : (
                  g.links.map((l) => (
                    <div key={l.id} className="flex justify-between">
                      <span>• {l.name} ({l.allocationPct}%)</span>
                      <span className="font-mono">{fmtInr(l.allocatedInrMinor)}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="flex justify-between text-xs text-[var(--muted)]">
                <span>Need {fmtInr(g.monthlyRequiredInrMinor)}/mo</span>
                <span>Target: {g.targetDate}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Create Financial Goal</h3>
              <button onClick={() => setModalOpen(false)} className="text-xs text-[var(--muted)]">✕ Close</button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Goal Name</span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Emergency Fund"
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Category</span>
                  <input
                    type="text"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Target Amount (INR)</span>
                  <input
                    type="number"
                    required
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Target Date</span>
                  <input
                    type="date"
                    required
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="text-[var(--muted)]">Link Accounts / Holdings (Allocation % prevents double counting):</div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {accounts.map((a) => {
                    const key = `account:${a.id}`;
                    const found = selectedLinks.find((l) => l.key === key);
                    return (
                      <div key={key} className="flex items-center justify-between gap-2 p-2 rounded border border-[var(--border)]">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(found)}
                            onChange={() => toggleLink("account", a.id)}
                          />
                          <span>{a.name} ({a.category.replace("_", " ")})</span>
                        </label>
                        {found && (
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={found.allocationPct}
                            onChange={(e) => updatePct(key, Number(e.target.value))}
                            className="w-16 px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-right"
                          />
                        )}
                      </div>
                    );
                  })}
                  {holdings.map((h) => {
                    const key = `holding:${h.id}`;
                    const found = selectedLinks.find((l) => l.key === key);
                    return (
                      <div key={key} className="flex items-center justify-between gap-2 p-2 rounded border border-[var(--border)]">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(found)}
                            onChange={() => toggleLink("holding", h.id)}
                          />
                          <span>{h.symbol} — {h.name}</span>
                        </label>
                        {found && (
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={found.allocationPct}
                            onChange={(e) => updatePct(key, Number(e.target.value))}
                            className="w-16 px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-right"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 rounded border border-[var(--border)]">Cancel</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-[var(--primary)] text-white font-medium">Save Goal</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
