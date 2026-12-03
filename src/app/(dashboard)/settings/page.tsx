"use client";

import { useEffect, useState } from "react";
import { apiDownload, apiFetch } from "@/lib/client-api";

type SettingsProfile = {
  uid: string;
  userId: string;
  primaryCurrency: "INR" | "USD";
  usdInrRate: number;
  sharing: {
    shareMode: "full" | "partial" | "revoked";
    permissions: {
      myInvestments?: "none" | "read" | "write";
      sharedInvestments?: "none" | "read" | "write";
      sharedGoals?: "none" | "read" | "write";
      expenses?: "none" | "shared_only" | "full";
    };
  };
};

export default function SettingsPage() {
  const [profile, setProfile] = useState<SettingsProfile | null>(null);
  const [usdInrRate, setUsdInrRate] = useState("84");
  const [primaryCurrency, setPrimaryCurrency] = useState<"INR" | "USD">("INR");
  const [shareMode, setShareMode] = useState<"full" | "partial" | "revoked">("revoked");
  const [perms, setPerms] = useState({
    myInvestments: "none" as "none" | "read" | "write",
    sharedInvestments: "read" as "none" | "read" | "write",
    sharedGoals: "read" as "none" | "read" | "write",
    expenses: "none" as "none" | "shared_only" | "full",
  });
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const res = await apiFetch<{ profile: SettingsProfile }>("/api/settings");
      setProfile(res.profile);
      setPrimaryCurrency(res.profile.primaryCurrency);
      setUsdInrRate(String(res.profile.usdInrRate));
      setShareMode(res.profile.sharing.shareMode || "revoked");
      setPerms({
        myInvestments: res.profile.sharing.permissions?.myInvestments ?? "none",
        sharedInvestments: res.profile.sharing.permissions?.sharedInvestments ?? "read",
        sharedGoals: res.profile.sharing.permissions?.sharedGoals ?? "read",
        expenses: res.profile.sharing.permissions?.expenses ?? "none",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load settings");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function savePreferences(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    setError("");
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          primaryCurrency,
          usdInrRate: Number(usdInrRate),
          shareMode,
          permissions: perms,
        }),
      });
      setStatusMsg("Settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    }
  }

  async function handleExport(format: "pdf" | "csv" | "json") {
    setError("");
    try {
      await apiDownload(
        "/api/export",
        { fromDate, toDate, format },
        `finledger_${fromDate}_to_${toDate}.${format}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Settings, Data Export &amp; Partner Sharing</h1>
        <p className="text-xs text-[var(--muted)]">
          Configure currency rates, export AI-ready monthly/custom reports, and prepare Phase 2 sharing rules
        </p>
      </div>

      {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}
      {error && <div className="text-xs text-red-400">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={savePreferences} className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4 text-xs">
          <h2 className="text-sm font-semibold">Account &amp; Currency</h2>
          <label className="block space-y-1">
            <span className="text-[var(--muted)]">User ID</span>
            <input
              type="text"
              disabled
              value={profile?.userId || ""}
              className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] opacity-70"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">Primary Currency</span>
              <select
                value={primaryCurrency}
                onChange={(e) => setPrimaryCurrency(e.target.value as "INR" | "USD")}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">USD → INR FX Rate</span>
              <input
                type="number"
                step="0.01"
                value={usdInrRate}
                onChange={(e) => setUsdInrRate(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono"
              />
            </label>
          </div>
          <button type="submit" className="px-4 py-1.5 rounded bg-[var(--primary)] text-white font-medium">
            Save Preferences
          </button>
        </form>

        <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-semibold">Export Data (Monthly or Custom Duration)</h2>
            <p className="text-[var(--muted)]">
              Includes Cashflow, Expenses, Banks/Savings, Investments, and Goals — structured for Phase 2 AI analysis.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">From Date</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">To Date</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleExport("pdf")}
              className="px-3 py-1.5 rounded bg-[var(--primary)] text-white font-medium"
            >
              Download PDF Report
            </button>
            <button
              type="button"
              onClick={() => handleExport("csv")}
              className="px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
            >
              Download CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport("json")}
              className="px-3 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
            >
              Download AI Snapshot (JSON)
            </button>
          </div>
        </div>
      </div>

      <form onSubmit={savePreferences} className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Partner Sharing Controls</h2>
          <span className="px-2 py-0.5 rounded bg-white/5 text-[var(--muted)]">Phase 2 Ready (Saved in DB)</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="flex items-start gap-2 p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="radio"
              name="shareMode"
              checked={shareMode === "full"}
              onChange={() => setShareMode("full")}
            />
            <div>
              <div className="font-medium">Full Sharing</div>
              <div className="text-[var(--muted)]">Full read/write across modules.</div>
            </div>
          </label>
          <label className="flex items-start gap-2 p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="radio"
              name="shareMode"
              checked={shareMode === "partial"}
              onChange={() => setShareMode("partial")}
            />
            <div>
              <div className="font-medium">Partial / Granular</div>
              <div className="text-[var(--muted)]">Per-tab read/write control.</div>
            </div>
          </label>
          <label className="flex items-start gap-2 p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="radio"
              name="shareMode"
              checked={shareMode === "revoked"}
              onChange={() => setShareMode("revoked")}
            />
            <div>
              <div className="font-medium text-rose-400">Revoked / Private</div>
              <div className="text-[var(--muted)]">No partner access (Phase 1 default).</div>
            </div>
          </label>
        </div>

        {shareMode === "partial" && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
            <label className="space-y-1">
              <span className="text-[var(--muted)]">My Investments</span>
              <select
                value={perms.myInvestments}
                onChange={(e) => setPerms({ ...perms, myInvestments: e.target.value as "none" | "read" | "write" })}
                className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="none">Hidden</option>
                <option value="read">Read Only</option>
                <option value="write">Read &amp; Write</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--muted)]">Shared Investments</span>
              <select
                value={perms.sharedInvestments}
                onChange={(e) => setPerms({ ...perms, sharedInvestments: e.target.value as "none" | "read" | "write" })}
                className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="none">Hidden</option>
                <option value="read">Read Only</option>
                <option value="write">Read &amp; Write</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--muted)]">Shared Goals</span>
              <select
                value={perms.sharedGoals}
                onChange={(e) => setPerms({ ...perms, sharedGoals: e.target.value as "none" | "read" | "write" })}
                className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="none">Hidden</option>
                <option value="read">Read Only</option>
                <option value="write">Read &amp; Write</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--muted)]">Expenses</span>
              <select
                value={perms.expenses}
                onChange={(e) => setPerms({ ...perms, expenses: e.target.value as "none" | "shared_only" | "full" })}
                className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]"
              >
                <option value="none">Hidden</option>
                <option value="shared_only">Shared Only</option>
                <option value="full">Full Access</option>
              </select>
            </label>
          </div>
        )}

        <button type="submit" className="px-4 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)]">
          Save Sharing Config
        </button>
      </form>

      <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3 text-xs">
        <h2 className="text-sm font-semibold">iPhone PWA, SMS Auto-Popup &amp; Missed SMS Workflow</h2>
        <p className="text-[var(--muted)]">
          Your iPhone PWA stores everything offline inside AES-256-GCM encrypted IndexedDB and never sends
          financial records to any server.
        </p>
        <div className="space-y-2 text-slate-300">
          <div>
            <span className="font-semibold text-white">1. Install on iPhone (Free):</span> Open your hosted
            GitHub Pages PWA URL in Safari → Share → <em>Add to Home Screen</em>. First-time setup lets you
            import your Mac <code>.flsync</code> file.
          </div>
          <div>
            <span className="font-semibold text-white">2. Instant SMS Auto-Popup (Apple Shortcuts):</span>
            <ol className="list-decimal list-inside mt-1 space-y-1 text-[var(--muted)]">
              <li>
                Open iOS <strong>Shortcuts</strong> → Automation → <strong>+</strong> →{" "}
                <strong>Message</strong> → <em>Message Contains</em>: <code>debited</code> (add another for{" "}
                <code>credited</code> / <code>UPI</code>), select <strong>Run After Confirmation</strong>.
              </li>
              <li>
                Add action <strong>URL Encode</strong> on <em>Shortcut Input</em> (Text).
              </li>
              <li>
                Add action <strong>Open URLs</strong> pointing to:{" "}
                <code className="block mt-1 p-2 rounded bg-[var(--bg)] border border-[var(--border)] text-emerald-300 break-all">
                  https://&lt;your-username&gt;.github.io/finledger/overview#quick=%7B%22sms%22%3A%22[URL_Encoded_Text]%22%7D
                </code>
              </li>
              <li>
                Because data stays in the <code>#quick=</code> URL fragment, iOS passes the SMS locally into the
                PWA (after you unlock) without transmitting any transaction data to GitHub or any server.
              </li>
            </ol>
          </div>
          <div>
            <span className="font-semibold text-white">3. Missed 4–5 SMS in a Day?</span> Select multiple bank
            SMS texts on iPhone (or tap notifications anytime later), open FinLedger → tap{" "}
            <strong>Paste SMS</strong> → paste all 4–5 messages at once → FinLedger parses amounts, banks,
            dates, categories, and duplicate warnings into one batch review queue.
          </div>
        </div>
      </div>
    </div>
  );
}
