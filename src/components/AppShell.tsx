"use client";

import { Eye, EyeOff, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  apiFetch,
  BASE_PATH,
  fmtNative,
  IS_PWA_MODE,
  setFiguresMasked,
  usePrivacyMask,
} from "@/lib/client-api";
import { parseQuickHashPayload, type QuickPrefillDraft } from "@/lib/core/sms-parser";
import { consumePendingQuickHash } from "@/lib/pwa/pending-hash";
import { bindPwaAutoLock } from "@/lib/pwa/vault-idb";
import { QuickEntryModal, type AccountDto, type CategoryDto } from "./QuickEntryModal";
import { SmsBatchModal } from "./SmsBatchModal";

const NAV_ITEMS = [
  { href: "/overview", label: "Overview", dot: "bg-blue-500" },
  { href: "/reports", label: "Reports & Charts", dot: "bg-amber-400" },
  { href: "/expenses", label: "Expenses & Transfers", dot: "bg-rose-500" },
  { href: "/savings", label: "All Savings & Banks", dot: "bg-emerald-500" },
  { href: "/investments", label: "Investments", dot: "bg-indigo-400" },
  { href: "/goals", label: "Financial Goals", dot: "bg-purple-500" },
  { href: "/sync", label: "Sync & Import", dot: "bg-cyan-400" },
  { href: "/settings", label: "Settings & Sharing", dot: "bg-slate-400" },
];

type TxLite = {
  occurredAt: string;
  amountMinor: number;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [userId, setUserId] = useState<string>("");
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [smsDrafts, setSmsDrafts] = useState<QuickPrefillDraft[] | null>(null);
  const masked = usePrivacyMask();

  const checkQuickHashTrigger = useCallback(async (acctList: AccountDto[]) => {
    if (typeof window === "undefined") return;
    const rawHash = window.location.hash;
    const hasUrlTrigger = rawHash.includes("quick=") || rawHash.includes("batch=");
    const targetHash = hasUrlTrigger ? rawHash : consumePendingQuickHash();
    if (!targetHash) return;

    if (hasUrlTrigger) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }

    try {
      const [catRes, txRes] = await Promise.all([
        apiFetch<{ categories: CategoryDto[] }>("/api/categories"),
        apiFetch<{ transactions: TxLite[] }>("/api/transactions"),
      ]);
      const parsed = parseQuickHashPayload(targetHash, acctList, catRes.categories, txRes.transactions);
      setSmsDrafts(parsed);
      setSmsOpen(true);
    } catch {
      setSmsDrafts(null);
      setSmsOpen(true);
    }
  }, []);

  const loadSidebar = useCallback(async () => {
    try {
      const me = await apiFetch<{ authenticated: boolean; user?: { userId: string } }>("/api/auth/me");
      if (!me.authenticated) {
        router.replace("/login");
        return;
      }
      setUserId(me.user?.userId || "");
      const acctRes = await apiFetch<{ accounts: AccountDto[] }>("/api/accounts");
      setAccounts(acctRes.accounts);
      await checkQuickHashTrigger(acctRes.accounts);
    } catch {
      router.replace("/login");
    }
  }, [checkQuickHashTrigger, router]);

  useEffect(() => {
    loadSidebar();
  }, [pathname, loadSidebar]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (IS_PWA_MODE && userId && "serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${BASE_PATH}/sw.js`).catch(() => null);
    }
    const onHashChange = () => {
      checkQuickHashTrigger(accounts);
    };
    window.addEventListener("hashchange", onHashChange);
    const unbindLock = IS_PWA_MODE ? bindPwaAutoLock(() => router.replace("/login")) : () => {};
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      unbindLock();
    };
  }, [accounts, checkQuickHashTrigger, router, userId]);

  async function handleSignOut() {
    await apiFetch("/api/auth/signout", { method: "POST" }).catch(() => null);
    router.replace("/login");
  }

  const liquidBanks = accounts.filter((a) =>
    ["bank_checking", "bank_savings", "credit_card", "cash"].includes(a.category)
  );

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-[var(--sidebar)] border-b border-[var(--border)] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[var(--primary)] text-white flex items-center justify-center font-bold text-sm">
            F
          </div>
          <span className="font-semibold text-sm">FinLedger</span>
          <span className="hidden sm:inline text-xs text-[var(--muted)]">
            {IS_PWA_MODE ? "Offline Phone Vault" : "Encrypted Local Vault"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setFiguresMasked(!masked)}
            title={masked ? "Show financial figures" : "Mask all financial figures"}
            aria-pressed={masked}
            className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors ${
              masked
                ? "border-amber-400/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-white"
            }`}
          >
            {masked ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{masked ? "Show Figures" : "Hide Figures"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSmsDrafts(null);
              setSmsOpen(true);
            }}
            className="px-2.5 sm:px-3 py-1.5 rounded-md border border-emerald-600/50 bg-emerald-950/30 text-emerald-300 text-xs font-medium flex items-center gap-1.5 hover:bg-emerald-900/40"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Paste SMS</span>
          </button>
          <button
            onClick={() => setQuickOpen(true)}
            className="px-2.5 sm:px-3 py-1.5 rounded-md bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90"
          >
            + Quick Entry
          </button>
          <button
            onClick={handleSignOut}
            className="px-2.5 sm:px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] text-xs text-[var(--muted)] hover:text-white"
          >
            <span className="hidden sm:inline">Lock &amp; Sign Out</span>
            <span className="sm:hidden">Lock</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row max-w-7xl w-full mx-auto">
        <aside className="md:w-60 shrink-0 border-b md:border-b-0 md:border-r border-[var(--border)] bg-[var(--sidebar)] p-3 md:p-4 flex md:flex-col justify-between gap-4">
          <div className="flex md:flex-col gap-1.5 overflow-x-auto w-full">
            {userId && (
              <div className="hidden md:block px-2 pb-2.5 mb-1 border-b border-[var(--border)] text-xs text-[var(--muted)]">
                Signed in as <span className="text-[var(--text)] font-medium">@{userId}</span>
              </div>
            )}
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap ${
                    active
                      ? "bg-white/10 text-white"
                      : "text-[var(--muted)] hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${item.dot}`} />
                  {item.label}
                </Link>
              );
            })}
          </div>

          <div className="hidden md:block pt-3 border-t border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-[var(--muted)] uppercase tracking-wider">
                Liquid Banks
              </span>
              <Link href="/savings" className="text-xs text-blue-400 hover:underline">
                All →
              </Link>
            </div>
            <div className="space-y-1.5 text-xs">
              {liquidBanks.length === 0 ? (
                <div className="px-2 py-2 rounded bg-[var(--card)] border border-[var(--border)] text-[var(--muted)]">
                  No bank accounts yet
                </div>
              ) : (
                liquidBanks.slice(0, 4).map((b) => (
                  <div
                    key={b.id}
                    className="flex justify-between gap-2 px-2 py-1.5 rounded bg-[var(--card)] border border-[var(--border)]"
                  >
                    <span className="truncate">{b.name}</span>
                    <span className={`font-mono tabular-nums ${b.balanceMinor < 0 ? "text-red-400" : ""}`}>
                      {fmtNative(b.balanceMinor, b.currency)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>

        <main className="flex-1 p-4 sm:p-6 pb-24 md:pb-6 space-y-6">{children}</main>
      </div>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--sidebar)]/95 backdrop-blur border-t border-[var(--border)] px-2 py-1.5 flex items-center justify-around text-[11px] safe-bottom">
        <Link
          href="/overview"
          className={`px-2 py-1 rounded ${pathname === "/overview" ? "text-white font-semibold" : "text-[var(--muted)]"}`}
        >
          Overview
        </Link>
        <Link
          href="/expenses"
          className={`px-2 py-1 rounded ${pathname === "/expenses" ? "text-white font-semibold" : "text-[var(--muted)]"}`}
        >
          Expenses
        </Link>
        <button
          type="button"
          onClick={() => {
            setSmsDrafts(null);
            setSmsOpen(true);
          }}
          className="px-3 py-1 rounded-full bg-emerald-600 text-white font-medium"
        >
          + SMS
        </button>
        <Link
          href="/sync"
          className={`px-2 py-1 rounded ${pathname === "/sync" ? "text-white font-semibold" : "text-[var(--muted)]"}`}
        >
          Sync
        </Link>
        <Link
          href="/settings"
          className={`px-2 py-1 rounded ${pathname === "/settings" ? "text-white font-semibold" : "text-[var(--muted)]"}`}
        >
          Settings
        </Link>
      </nav>

      <QuickEntryModal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onSaved={() => {
          window.dispatchEvent(new CustomEvent("finledger:refresh"));
          loadSidebar();
        }}
      />

      <SmsBatchModal
        open={smsOpen}
        initialDrafts={smsDrafts}
        onClose={() => {
          setSmsOpen(false);
          setSmsDrafts(null);
        }}
        onSaved={() => {
          window.dispatchEvent(new CustomEvent("finledger:refresh"));
          loadSidebar();
        }}
      />
    </div>
  );
}
