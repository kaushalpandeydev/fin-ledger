import {
  buildSnapshotFromRecords,
  computeGoalsProgress,
  computeOverviewMetrics,
  convertAmountBetweenCurrencies,
  snapshotToCsvText,
  snapshotToPdfDocumentBytes,
} from "@/lib/core/accounting";
import { decryptSyncEnvelope, encryptSyncEnvelope } from "@/lib/core/sync-crypto";
import { buildCategoryRemap, buildSyncPreview, type FlSyncPayload } from "@/lib/core/sync-engine";
import { computeHoldingTotals } from "@/lib/holdings-math";
import { fromMicroUnits, toMicroUnits, toMinorUnits, type CurrencyCode } from "@/lib/money";
import {
  createAccountSchema,
  createCategorySchema,
  createContributionSchema,
  createGoalSchema,
  createHoldingSchema,
  createTransactionSchema,
  exportRequestSchema,
  recoverSchema,
  signinSchema,
  signupSchema,
  syncCommitSchema,
  syncExportSchema,
  syncPreviewSchema,
  updateAccountSchema,
  updateGoalSchema,
  updateHoldingSchema,
  updateSettingsSchema,
} from "@/lib/validation";
import {
  createLocalVault,
  getUnlockedLocalState,
  hasLocalVaultSetup,
  isLocalVaultUnlocked,
  lockLocalVault,
  recoverLocalVault,
  saveLocalState,
  unlockLocalVault,
  type LocalVaultState,
} from "./vault-idb";

const DEFAULT_CATEGORIES = [
  { name: "Groceries", kind: "expense", budget: 1200000 },
  { name: "Housing & Rent", kind: "expense", budget: 3000000 },
  { name: "Dining Out", kind: "expense", budget: 600000 },
  { name: "Utilities & Bills", kind: "expense", budget: 500000 },
  { name: "Transport", kind: "expense", budget: 400000 },
  { name: "Healthcare", kind: "expense", budget: 300000 },
  { name: "Life Insurance", kind: "expense", budget: 0 },
  { name: "Health Insurance", kind: "expense", budget: 0 },
  { name: "Shopping", kind: "expense", budget: 500000 },
  { name: "Monthly Salary", kind: "income", budget: 0 },
];

function uuid(): string {
  return globalThis.crypto.randomUUID();
}

function apiError(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

function parseJsonBody(init?: RequestInit): unknown {
  if (!init?.body || typeof init.body !== "string") return {};
  return JSON.parse(init.body);
}

function makeEmptyState(uid: string, userId: string): LocalVaultState {
  return {
    profile: {
      uid,
      userId,
      primaryCurrency: "INR",
      usdInrRateMinor: 8400,
      sharing: { shareMode: "revoked", permissions: {}, status: "inactive" },
    },
    store: {
      accounts: [],
      categories: DEFAULT_CATEGORIES.map((c) => ({
        id: uuid(),
        ownerId: uid,
        name: c.name,
        kind: c.kind,
        monthlyBudgetMinor: c.budget,
      })),
      transactions: [],
      holdings: [],
      contributions: [],
      goals: [],
      goalLinks: [],
    },
  };
}

export async function localBootstrapFromSyncFile(
  fileContent: string,
  syncPassphrase: string,
  newLocalPassword: string
) {
  const payload = await decryptSyncEnvelope<FlSyncPayload>(fileContent, syncPassphrase);
  if (payload?.schemaVersion !== 1 || !payload.data) {
    apiError("Invalid sync file", 400);
  }
  const uid = uuid();
  const state: LocalVaultState = {
    profile: {
      uid,
      userId: payload.userProfile.userId,
      primaryCurrency: payload.userProfile.primaryCurrency,
      usdInrRateMinor: payload.userProfile.usdInrRateMinor,
      sharing: { shareMode: "revoked", permissions: {}, status: "inactive" },
    },
    store: {
      accounts: payload.data.accounts.map((a) => ({ ...a, ownerId: uid })),
      categories: payload.data.categories.map((c) => ({ ...c, ownerId: uid })),
      transactions: payload.data.transactions.map((t) => ({ ...t, ownerId: uid })),
      holdings: payload.data.holdings.map((h) => ({ ...h, ownerId: uid })),
      contributions: payload.data.contributions.map((c) => ({ ...c, ownerId: uid })),
      goals: payload.data.goals.map((g) => ({ ...g, ownerId: uid })),
      goalLinks: payload.data.goalLinks.map((l) => ({ ...l })),
    },
  };
  return createLocalVault(payload.userProfile.userId, newLocalPassword, state);
}

export async function localApiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const parsedUrl = new URL(url, "https://local.finledger");
  const path = parsedUrl.pathname;

  if (path === "/api/auth/me" && method === "GET") {
    const hasSetup = await hasLocalVaultSetup();
    if (!isLocalVaultUnlocked()) {
      return { authenticated: false, hasSetup } as T;
    }
    const { profile } = getUnlockedLocalState();
    return {
      authenticated: true,
      hasSetup,
      user: {
        uid: profile.uid,
        userId: profile.userId,
        primaryCurrency: profile.primaryCurrency,
        usdInrRate: profile.usdInrRateMinor / 100,
        sharing: profile.sharing,
      },
    } as T;
  }

  if (path === "/api/auth/signup" && method === "POST") {
    const body = signupSchema.parse(parseJsonBody(init));
    const uid = uuid();
    const { recoveryKey } = await createLocalVault(
      body.userId,
      body.password,
      makeEmptyState(uid, body.userId)
    );
    return { user: { uid, userId: body.userId }, recoveryKey } as T;
  }

  if (path === "/api/auth/signin" && method === "POST") {
    const body = signinSchema.parse(parseJsonBody(init));
    const state = await unlockLocalVault(body.userId, body.password);
    return { user: { uid: state.profile.uid, userId: state.profile.userId } } as T;
  }

  if (path === "/api/auth/recover" && method === "POST") {
    const body = recoverSchema.parse(parseJsonBody(init));
    const state = await recoverLocalVault(body.userId, body.recoveryKey, body.newPassword);
    return { user: { uid: state.profile.uid, userId: state.profile.userId } } as T;
  }

  if (path === "/api/auth/signout" && method === "POST") {
    lockLocalVault();
    return { ok: true } as T;
  }

  const state = getUnlockedLocalState();
  const { profile, store } = state;
  const rate = profile.usdInrRateMinor;

  if (path === "/api/overview" && method === "GET") {
    const month = parsedUrl.searchParams.get("month") || undefined;
    return { overview: computeOverviewMetrics(store, rate, month) } as T;
  }

  if (path === "/api/accounts" && method === "GET") {
    const active = store.accounts
      .filter((a) => a.isArchived === 0)
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    return { accounts: active } as T;
  }

  if (path === "/api/accounts" && method === "POST") {
    const body = createAccountSchema.parse(parseJsonBody(init));
    const account = {
      id: uuid(),
      ownerId: profile.uid,
      visibility: body.visibility,
      name: body.name,
      category: body.category,
      institution: body.institution,
      currency: body.currency,
      balanceMinor: toMinorUnits(body.balance),
      interestRateBps: Math.round(body.interestRatePct * 100),
      maturityDate: body.maturityDate ?? null,
      isArchived: 0,
      createdAt: new Date().toISOString(),
    };
    const next: LocalVaultState = {
      ...state,
      store: { ...store, accounts: [...store.accounts, account] },
    };
    await saveLocalState(next);
    return { account } as T;
  }

  if (path.startsWith("/api/accounts/") && method === "PATCH") {
    const id = path.split("/").pop() || "";
    const body = updateAccountSchema.parse(parseJsonBody(init));
    const idx = store.accounts.findIndex((a) => a.id === id);
    if (idx < 0) apiError("Account not found", 404);
    const updated = { ...store.accounts[idx] };
    if (body.name !== undefined) updated.name = body.name;
    if (body.institution !== undefined) updated.institution = body.institution;
    if (body.balance !== undefined) updated.balanceMinor = toMinorUnits(body.balance);
    if (body.interestRatePct !== undefined) updated.interestRateBps = Math.round(body.interestRatePct * 100);
    if (body.maturityDate !== undefined) updated.maturityDate = body.maturityDate;
    if (body.isArchived !== undefined) updated.isArchived = body.isArchived ? 1 : 0;

    const accounts = [...store.accounts];
    accounts[idx] = updated;
    await saveLocalState({ ...state, store: { ...store, accounts } });
    return { account: updated } as T;
  }

  if (path.startsWith("/api/accounts/") && method === "DELETE") {
    const id = path.split("/").pop() || "";
    const used = store.transactions.some((t) => t.sourceAccountId === id || t.destinationAccountId === id);
    const accounts = used
      ? store.accounts.map((a) => (a.id === id ? { ...a, isArchived: 1 } : a))
      : store.accounts.filter((a) => a.id !== id);
    await saveLocalState({ ...state, store: { ...store, accounts } });
    return (used ? { archived: true } : { deleted: true }) as T;
  }

  if (path === "/api/categories" && method === "GET") {
    const sorted = [...store.categories].sort((a, b) => a.name.localeCompare(b.name));
    return { categories: sorted } as T;
  }

  if (path === "/api/categories" && method === "POST") {
    const body = createCategorySchema.parse(parseJsonBody(init));
    const dup = store.categories.find(
      (c) => c.kind === body.kind && c.name.toLowerCase() === body.name.trim().toLowerCase()
    );
    if (dup) return { category: dup } as T;
    const category = {
      id: uuid(),
      ownerId: profile.uid,
      name: body.name.trim(),
      kind: body.kind,
      monthlyBudgetMinor: toMinorUnits(body.monthlyBudget),
    };
    await saveLocalState({
      ...state,
      store: { ...store, categories: [...store.categories, category] },
    });
    return { category } as T;
  }

  if (path === "/api/transactions" && method === "GET") {
    const fromDate = parsedUrl.searchParams.get("fromDate");
    const toDate = parsedUrl.searchParams.get("toDate");
    const entryType = parsedUrl.searchParams.get("entryType");
    const accountId = parsedUrl.searchParams.get("accountId");
    const search = parsedUrl.searchParams.get("search")?.toLowerCase();

    const rows = store.transactions
      .filter((t) => {
        if (fromDate && t.occurredAt < fromDate) return false;
        if (toDate && t.occurredAt > toDate) return false;
        if (entryType && entryType !== "all" && t.entryType !== entryType) return false;
        if (accountId && t.sourceAccountId !== accountId && t.destinationAccountId !== accountId) {
          return false;
        }
        if (search && !t.note.toLowerCase().includes(search)) return false;
        return true;
      })
      .sort((a, b) =>
        b.occurredAt !== a.occurredAt
          ? b.occurredAt.localeCompare(a.occurredAt)
          : b.createdAt.localeCompare(a.createdAt)
      )
      .slice(0, 500);

    return { transactions: rows } as T;
  }

  if (path === "/api/transactions" && method === "POST") {
    const body = createTransactionSchema.parse(parseJsonBody(init));
    const amountMinor = toMinorUnits(body.amount);
    const accounts = [...store.accounts];

    if (body.sourceAccountId && ["expense", "transfer", "saving"].includes(body.entryType)) {
      const idx = accounts.findIndex((a) => a.id === body.sourceAccountId);
      if (idx < 0) apiError("Invalid source account", 404);
      const delta = convertAmountBetweenCurrencies(
        amountMinor,
        body.currency,
        accounts[idx].currency as CurrencyCode,
        rate
      );
      accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor - delta };
    }

    if (body.destinationAccountId && ["salary_credit", "transfer", "saving"].includes(body.entryType)) {
      const idx = accounts.findIndex((a) => a.id === body.destinationAccountId);
      if (idx < 0) apiError("Invalid destination account", 404);
      const delta = convertAmountBetweenCurrencies(
        amountMinor,
        body.currency,
        accounts[idx].currency as CurrencyCode,
        rate
      );
      accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor + delta };
    }

    const transaction = {
      id: uuid(),
      ownerId: profile.uid,
      visibility: body.visibility,
      entryType: body.entryType,
      amountMinor,
      currency: body.currency,
      occurredAt: body.occurredAt,
      sourceAccountId: body.sourceAccountId ?? null,
      destinationAccountId: body.destinationAccountId ?? null,
      categoryId: body.categoryId ?? null,
      note: body.note,
      createdAt: new Date().toISOString(),
    };

    await saveLocalState({
      ...state,
      store: { ...store, accounts, transactions: [transaction, ...store.transactions] },
    });
    return { transaction } as T;
  }

  if (path.startsWith("/api/transactions/") && method === "DELETE") {
    const id = path.split("/").pop() || "";
    const existing = store.transactions.find((t) => t.id === id);
    if (!existing) apiError("Transaction not found", 404);
    const accounts = [...store.accounts];
    const txCurr = existing.currency as CurrencyCode;

    if (existing.sourceAccountId && ["expense", "transfer", "saving"].includes(existing.entryType)) {
      const idx = accounts.findIndex((a) => a.id === existing.sourceAccountId);
      if (idx >= 0) {
        const delta = convertAmountBetweenCurrencies(
          existing.amountMinor,
          txCurr,
          accounts[idx].currency as CurrencyCode,
          rate
        );
        accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor + delta };
      }
    }

    if (existing.destinationAccountId && ["salary_credit", "transfer", "saving"].includes(existing.entryType)) {
      const idx = accounts.findIndex((a) => a.id === existing.destinationAccountId);
      if (idx >= 0) {
        const delta = convertAmountBetweenCurrencies(
          existing.amountMinor,
          txCurr,
          accounts[idx].currency as CurrencyCode,
          rate
        );
        accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor - delta };
      }
    }

    await saveLocalState({
      ...state,
      store: {
        ...store,
        accounts,
        transactions: store.transactions.filter((t) => t.id !== id),
      },
    });
    return { deleted: true } as T;
  }

  if (path === "/api/holdings" && method === "GET") {
    const mapped = store.holdings
      .map((h) => ({
        ...h,
        units: fromMicroUnits(h.unitsMicro),
        vestedUnits: fromMicroUnits(h.vestedUnitsMicro),
        unvestedUnits: fromMicroUnits(h.unvestedUnitsMicro),
        ...computeHoldingTotals(h, rate),
      }))
      .sort((a, b) => a.assetClass.localeCompare(b.assetClass) || a.name.localeCompare(b.name));
    return { holdings: mapped, usdInrRateMinor: rate } as T;
  }

  if (path === "/api/holdings" && method === "POST") {
    const body = createHoldingSchema.parse(parseJsonBody(init));
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const investedAmountMinor = body.valuationMode === "amount" ? toMinorUnits(body.investedAmount ?? 0) : 0;
    const currentValueMinor =
      body.valuationMode === "amount" && body.currentValue !== undefined && body.currentValue !== null
        ? toMinorUnits(body.currentValue)
        : null;

    const holding = {
      id: uuid(),
      ownerId: profile.uid,
      visibility: body.visibility,
      assetClass: body.assetClass,
      symbol: body.symbol.trim().toUpperCase(),
      name: body.name.trim(),
      platform: body.platform.trim(),
      currency: body.currency,
      valuationMode: body.valuationMode,
      investedAmountMinor,
      currentValueMinor,
      unitsMicro: toMicroUnits(body.units),
      avgBuyPriceMinor: toMinorUnits(body.avgBuyPrice),
      currentPriceMinor: toMinorUnits(body.currentPrice),
      vestedUnitsMicro: toMicroUnits(body.vestedUnits),
      unvestedUnitsMicro: toMicroUnits(body.unvestedUnits),
      linkedAccountId: body.linkedAccountId ?? null,
      lastPricedAt: body.lastPricedAt ?? nowDate,
      updatedAt: nowIso,
    };

    const accounts = [...store.accounts];
    const transactions = [...store.transactions];
    const contributions = [...store.contributions];

    if (body.sourceAccountId && investedAmountMinor > 0) {
      const idx = accounts.findIndex((a) => a.id === body.sourceAccountId);
      if (idx < 0) apiError("Source bank account not found", 404);
      const delta = convertAmountBetweenCurrencies(
        investedAmountMinor,
        body.currency,
        accounts[idx].currency as CurrencyCode,
        rate
      );
      accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor - delta };
      const txId = uuid();
      transactions.unshift({
        id: txId,
        ownerId: profile.uid,
        visibility: holding.visibility,
        entryType: "saving",
        amountMinor: investedAmountMinor,
        currency: holding.currency,
        occurredAt: body.occurredAt ?? nowDate,
        sourceAccountId: accounts[idx].id,
        destinationAccountId: null,
        categoryId: null,
        note: `Initial Investment — ${holding.name}`,
        createdAt: nowIso,
      });
      contributions.unshift({
        id: uuid(),
        ownerId: profile.uid,
        holdingId: holding.id,
        contributionType: "lumpsum",
        amountMinor: investedAmountMinor,
        currency: holding.currency,
        occurredAt: body.occurredAt ?? nowDate,
        sourceAccountId: accounts[idx].id,
        transactionId: txId,
        note: `Initial Investment — ${holding.name}`,
        createdAt: nowIso,
      });
    }

    await saveLocalState({
      ...state,
      store: {
        ...store,
        accounts,
        transactions,
        contributions,
        holdings: [...store.holdings, holding],
      },
    });
    return { holding } as T;
  }

  if (path.match(/^\/api\/holdings\/[^/]+\/contributions$/) && method === "GET") {
    const holdingId = path.split("/")[3];
    const rows = store.contributions
      .filter((c) => c.holdingId === holdingId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt));
    return { contributions: rows } as T;
  }

  if (path.match(/^\/api\/holdings\/[^/]+\/contributions$/) && method === "POST") {
    const holdingId = path.split("/")[3];
    const body = createContributionSchema.parse(parseJsonBody(init));
    const hIdx = store.holdings.findIndex((h) => h.id === holdingId);
    if (hIdx < 0) apiError("Holding not found", 404);
    const holding = store.holdings[hIdx];
    const amountMinor = toMinorUnits(body.amount);
    const nowIso = new Date().toISOString();

    const accounts = [...store.accounts];
    const transactions = [...store.transactions];
    let transactionId: string | null = null;

    if (body.sourceAccountId) {
      const aIdx = accounts.findIndex((a) => a.id === body.sourceAccountId);
      if (aIdx < 0) apiError("Source bank account not found", 404);
      const delta = convertAmountBetweenCurrencies(
        amountMinor,
        holding.currency as CurrencyCode,
        accounts[aIdx].currency as CurrencyCode,
        rate
      );
      accounts[aIdx] = { ...accounts[aIdx], balanceMinor: accounts[aIdx].balanceMinor - delta };
      transactionId = uuid();
      transactions.unshift({
        id: transactionId,
        ownerId: profile.uid,
        visibility: holding.visibility,
        entryType: "saving",
        amountMinor,
        currency: holding.currency,
        occurredAt: body.occurredAt,
        sourceAccountId: accounts[aIdx].id,
        destinationAccountId: null,
        categoryId: null,
        note: body.note || `${body.contributionType.toUpperCase()} — ${holding.name}`,
        createdAt: nowIso,
      });
    }

    const holdings = [...store.holdings];
    holdings[hIdx] = {
      ...holding,
      investedAmountMinor: holding.investedAmountMinor + amountMinor,
      currentValueMinor:
        holding.currentValueMinor !== null ? holding.currentValueMinor + amountMinor : null,
      updatedAt: nowIso,
    };

    const contribution = {
      id: uuid(),
      ownerId: profile.uid,
      holdingId: holding.id,
      contributionType: body.contributionType,
      amountMinor,
      currency: holding.currency,
      occurredAt: body.occurredAt,
      sourceAccountId: body.sourceAccountId ?? null,
      transactionId,
      note: body.note,
      createdAt: nowIso,
    };

    await saveLocalState({
      ...state,
      store: {
        ...store,
        accounts,
        transactions,
        holdings,
        contributions: [contribution, ...store.contributions],
      },
    });
    return { contribution } as T;
  }

  if (path.startsWith("/api/holdings/contributions/") && method === "DELETE") {
    const contribId = path.split("/").pop() || "";
    const contrib = store.contributions.find((c) => c.id === contribId);
    if (!contrib) apiError("Installment not found", 404);

    const holdings = store.holdings.map((h) =>
      h.id === contrib.holdingId && h.valuationMode === "amount"
        ? {
            ...h,
            investedAmountMinor: Math.max(0, h.investedAmountMinor - contrib.amountMinor),
            currentValueMinor:
              h.currentValueMinor !== null ? Math.max(0, h.currentValueMinor - contrib.amountMinor) : null,
            updatedAt: new Date().toISOString(),
          }
        : h
    );

    const accounts = [...store.accounts];
    let transactions = store.transactions;
    if (contrib.transactionId) {
      const linked = store.transactions.find((t) => t.id === contrib.transactionId);
      if (linked && linked.sourceAccountId) {
        const aIdx = accounts.findIndex((a) => a.id === linked.sourceAccountId);
        if (aIdx >= 0) {
          const restore = convertAmountBetweenCurrencies(
            linked.amountMinor,
            linked.currency as CurrencyCode,
            accounts[aIdx].currency as CurrencyCode,
            rate
          );
          accounts[aIdx] = { ...accounts[aIdx], balanceMinor: accounts[aIdx].balanceMinor + restore };
        }
      }
      transactions = store.transactions.filter((t) => t.id !== contrib.transactionId);
    }

    await saveLocalState({
      ...state,
      store: {
        ...store,
        accounts,
        transactions,
        holdings,
        contributions: store.contributions.filter((c) => c.id !== contribId),
      },
    });
    return { deleted: true } as T;
  }

  if (path.startsWith("/api/holdings/") && method === "PATCH") {
    const id = path.split("/").pop() || "";
    const body = updateHoldingSchema.parse(parseJsonBody(init));
    const idx = store.holdings.findIndex((h) => h.id === id);
    if (idx < 0) apiError("Holding not found", 404);
    const updated = { ...store.holdings[idx], updatedAt: new Date().toISOString() };
    if (body.name !== undefined) updated.name = body.name.trim();
    if (body.symbol !== undefined) updated.symbol = body.symbol.trim().toUpperCase();
    if (body.platform !== undefined) updated.platform = body.platform.trim();
    if (body.investedAmount !== undefined) updated.investedAmountMinor = toMinorUnits(body.investedAmount);
    if (body.currentValue !== undefined) {
      updated.currentValueMinor = body.currentValue === null ? null : toMinorUnits(body.currentValue);
      updated.lastPricedAt = body.lastPricedAt ?? new Date().toISOString().slice(0, 10);
    }

    const holdings = [...store.holdings];
    holdings[idx] = updated;
    await saveLocalState({ ...state, store: { ...store, holdings } });
    return { holding: updated } as T;
  }

  if (path.startsWith("/api/holdings/") && method === "DELETE") {
    const id = path.split("/").pop() || "";
    await saveLocalState({
      ...state,
      store: {
        ...store,
        holdings: store.holdings.filter((h) => h.id !== id),
        contributions: store.contributions.filter((c) => c.holdingId !== id),
        goalLinks: store.goalLinks.filter((l) => l.holdingId !== id),
      },
    });
    return { deleted: true } as T;
  }

  if (path === "/api/goals" && method === "GET") {
    const goals = computeGoalsProgress(
      store.goals,
      store.goalLinks,
      store.accounts.filter((a) => a.isArchived === 0),
      store.holdings,
      rate
    );
    return { goals } as T;
  }

  if (path === "/api/goals" && method === "POST") {
    const body = createGoalSchema.parse(parseJsonBody(init));
    const goalId = uuid();
    const goal = {
      id: goalId,
      ownerId: profile.uid,
      visibility: body.visibility,
      name: body.name,
      targetAmountMinor: toMinorUnits(body.targetAmount),
      currency: body.currency,
      targetDate: body.targetDate,
      category: body.category,
      createdAt: new Date().toISOString(),
    };
    const newLinks = body.links.map((l) => ({
      id: uuid(),
      goalId,
      targetType: l.targetType,
      accountId: l.targetType === "account" ? (l.accountId ?? null) : null,
      holdingId: l.targetType === "holding" ? (l.holdingId ?? null) : null,
      allocationPct: l.allocationPct,
    }));
    await saveLocalState({
      ...state,
      store: {
        ...store,
        goals: [...store.goals, goal],
        goalLinks: [...store.goalLinks, ...newLinks],
      },
    });
    return { id: goalId } as T;
  }

  if (path.startsWith("/api/goals/") && method === "PATCH") {
    const id = path.split("/").pop() || "";
    const body = updateGoalSchema.parse(parseJsonBody(init));
    const idx = store.goals.findIndex((g) => g.id === id);
    if (idx < 0) apiError("Goal not found", 404);
    const updated = { ...store.goals[idx] };
    if (body.name !== undefined) updated.name = body.name;
    if (body.targetAmount !== undefined) updated.targetAmountMinor = toMinorUnits(body.targetAmount);
    if (body.targetDate !== undefined) updated.targetDate = body.targetDate;
    if (body.category !== undefined) updated.category = body.category;

    const goals = [...store.goals];
    goals[idx] = updated;
    let goalLinks = store.goalLinks;
    if (body.links !== undefined) {
      goalLinks = [
        ...store.goalLinks.filter((l) => l.goalId !== id),
        ...body.links.map((l) => ({
          id: uuid(),
          goalId: id,
          targetType: l.targetType,
          accountId: l.targetType === "account" ? (l.accountId ?? null) : null,
          holdingId: l.targetType === "holding" ? (l.holdingId ?? null) : null,
          allocationPct: l.allocationPct,
        })),
      ];
    }
    await saveLocalState({ ...state, store: { ...store, goals, goalLinks } });
    return { updated: true } as T;
  }

  if (path.startsWith("/api/goals/") && method === "DELETE") {
    const id = path.split("/").pop() || "";
    await saveLocalState({
      ...state,
      store: {
        ...store,
        goals: store.goals.filter((g) => g.id !== id),
        goalLinks: store.goalLinks.filter((l) => l.goalId !== id),
      },
    });
    return { deleted: true } as T;
  }

  if (path === "/api/settings" && method === "GET") {
    return {
      profile: {
        uid: profile.uid,
        userId: profile.userId,
        primaryCurrency: profile.primaryCurrency,
        usdInrRate: profile.usdInrRateMinor / 100,
        sharing: profile.sharing,
      },
    } as T;
  }

  if (path === "/api/settings" && method === "PATCH") {
    const body = updateSettingsSchema.parse(parseJsonBody(init));
    const nextProfile = { ...profile };
    if (body.primaryCurrency !== undefined) nextProfile.primaryCurrency = body.primaryCurrency;
    if (body.usdInrRate !== undefined) nextProfile.usdInrRateMinor = toMinorUnits(body.usdInrRate);
    if (body.shareMode !== undefined || body.permissions !== undefined) {
      nextProfile.sharing = {
        ...nextProfile.sharing,
        shareMode: body.shareMode ?? nextProfile.sharing.shareMode,
        permissions: { ...nextProfile.sharing.permissions, ...(body.permissions ?? {}) },
      };
    }
    await saveLocalState({ ...state, profile: nextProfile });
    return {
      profile: {
        uid: nextProfile.uid,
        userId: nextProfile.userId,
        primaryCurrency: nextProfile.primaryCurrency,
        usdInrRate: nextProfile.usdInrRateMinor / 100,
        sharing: nextProfile.sharing,
      },
    } as T;
  }

  if (path === "/api/sync/preview" && method === "POST") {
    const body = syncPreviewSchema.parse(parseJsonBody(init));
    const incoming = await decryptSyncEnvelope<FlSyncPayload>(body.fileContent, body.passphrase);
    const preview = buildSyncPreview(store, incoming, rate);
    return { preview } as T;
  }

  if (path === "/api/sync/commit" && method === "POST") {
    const body = syncCommitSchema.parse(parseJsonBody(init));
    const incoming = await decryptSyncEnvelope<FlSyncPayload>(body.fileContent, body.passphrase);
    const selected = new Set(body.selectedKeys);
    const categoryRemap = buildCategoryRemap(store, incoming);

    const accounts = [...store.accounts];
    const categories = [...store.categories];
    const holdings = [...store.holdings];
    const transactions = [...store.transactions];
    const contributions = [...store.contributions];
    const goals = [...store.goals];
    const goalLinks = [...store.goalLinks];

    const catIds = new Set(categories.map((c) => c.id));
    const acctIds = new Set(accounts.map((a) => a.id));
    const holdIds = new Set(holdings.map((h) => h.id));
    const txIds = new Set(transactions.map((t) => t.id));
    const contribIds = new Set(contributions.map((c) => c.id));
    const goalIds = new Set(goals.map((g) => g.id));

    let added = 0;
    let updated = 0;

    for (const c of incoming.data.categories) {
      if (!selected.has(`category:${c.id}`) || catIds.has(c.id) || categoryRemap[c.id]) continue;
      categories.push({ ...c, ownerId: profile.uid });
      catIds.add(c.id);
      added++;
    }

    for (const a of incoming.data.accounts) {
      if (!selected.has(`account:${a.id}`)) continue;
      if (!acctIds.has(a.id)) {
        accounts.push({ ...a, ownerId: profile.uid });
        acctIds.add(a.id);
        added++;
      } else {
        const idx = accounts.findIndex((x) => x.id === a.id);
        accounts[idx] = {
          ...accounts[idx],
          name: a.name,
          institution: a.institution,
          interestRateBps: a.interestRateBps,
          maturityDate: a.maturityDate,
          isArchived: a.isArchived,
        };
        updated++;
      }
    }

    const newHoldIds = new Set<string>();
    for (const h of incoming.data.holdings) {
      if (!selected.has(`holding:${h.id}`)) continue;
      if (!holdIds.has(h.id)) {
        holdings.push({ ...h, ownerId: profile.uid });
        holdIds.add(h.id);
        newHoldIds.add(h.id);
        added++;
      } else {
        const idx = holdings.findIndex((x) => x.id === h.id);
        holdings[idx] = {
          ...holdings[idx],
          name: h.name,
          symbol: h.symbol,
          platform: h.platform,
          currentValueMinor: h.currentValueMinor,
          lastPricedAt: h.lastPricedAt,
          updatedAt: h.updatedAt,
        };
        updated++;
      }
    }

    for (const t of incoming.data.transactions) {
      if (!selected.has(`transaction:${t.id}`) || txIds.has(t.id)) continue;
      const resolvedCatId = t.categoryId ? (categoryRemap[t.categoryId] ?? t.categoryId) : null;
      const validCatId = resolvedCatId && catIds.has(resolvedCatId) ? resolvedCatId : null;
      const validSrcId = t.sourceAccountId && acctIds.has(t.sourceAccountId) ? t.sourceAccountId : null;
      const validDstId = t.destinationAccountId && acctIds.has(t.destinationAccountId) ? t.destinationAccountId : null;

      if (validSrcId && ["expense", "transfer", "saving"].includes(t.entryType)) {
        const idx = accounts.findIndex((a) => a.id === validSrcId);
        if (idx >= 0) {
          const delta = convertAmountBetweenCurrencies(
            t.amountMinor,
            t.currency as CurrencyCode,
            accounts[idx].currency as CurrencyCode,
            rate
          );
          accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor - delta };
        }
      }
      if (validDstId && ["salary_credit", "transfer", "saving"].includes(t.entryType)) {
        const idx = accounts.findIndex((a) => a.id === validDstId);
        if (idx >= 0) {
          const delta = convertAmountBetweenCurrencies(
            t.amountMinor,
            t.currency as CurrencyCode,
            accounts[idx].currency as CurrencyCode,
            rate
          );
          accounts[idx] = { ...accounts[idx], balanceMinor: accounts[idx].balanceMinor + delta };
        }
      }

      transactions.push({
        ...t,
        ownerId: profile.uid,
        categoryId: validCatId,
        sourceAccountId: validSrcId,
        destinationAccountId: validDstId,
      });
      txIds.add(t.id);
      added++;
    }

    for (const c of incoming.data.contributions) {
      if (!selected.has(`contribution:${c.id}`) || contribIds.has(c.id) || !holdIds.has(c.holdingId)) continue;
      if (!newHoldIds.has(c.holdingId)) {
        const hIdx = holdings.findIndex((h) => h.id === c.holdingId);
        if (hIdx >= 0 && holdings[hIdx].valuationMode === "amount") {
          holdings[hIdx] = {
            ...holdings[hIdx],
            investedAmountMinor: holdings[hIdx].investedAmountMinor + c.amountMinor,
            currentValueMinor:
              holdings[hIdx].currentValueMinor !== null
                ? holdings[hIdx].currentValueMinor! + c.amountMinor
                : null,
          };
        }
      }
      contributions.push({
        ...c,
        ownerId: profile.uid,
        sourceAccountId: c.sourceAccountId && acctIds.has(c.sourceAccountId) ? c.sourceAccountId : null,
        transactionId: c.transactionId && txIds.has(c.transactionId) ? c.transactionId : null,
      });
      contribIds.add(c.id);
      added++;
    }

    for (const g of incoming.data.goals) {
      if (!selected.has(`goal:${g.id}`)) continue;
      if (!goalIds.has(g.id)) {
        goals.push({ ...g, ownerId: profile.uid });
        for (const l of incoming.data.goalLinks.filter((x) => x.goalId === g.id)) {
          goalLinks.push({ ...l });
        }
        goalIds.add(g.id);
        added++;
      } else {
        const idx = goals.findIndex((x) => x.id === g.id);
        goals[idx] = {
          ...goals[idx],
          name: g.name,
          targetAmountMinor: g.targetAmountMinor,
          targetDate: g.targetDate,
          category: g.category,
        };
        updated++;
      }
    }

    await saveLocalState({
      ...state,
      store: { accounts, categories, transactions, holdings, contributions, goals, goalLinks },
    });
    return { result: { added, updated } } as T;
  }

  apiError("Endpoint not supported in offline mode", 404);
}

export async function localApiDownload(url: string, body: unknown): Promise<{ blob: Blob; filename: string }> {
  const state = getUnlockedLocalState();
  const { profile, store } = state;

  if (url === "/api/export") {
    const parsed = exportRequestSchema.parse(body);
    const snapshot = buildSnapshotFromRecords(store, profile.usdInrRateMinor, parsed.fromDate, parsed.toDate);
    const stem = `finledger_${parsed.fromDate}_to_${parsed.toDate}`;

    if (parsed.format === "json") {
      return {
        blob: new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }),
        filename: `${stem}.json`,
      };
    }
    if (parsed.format === "csv") {
      return {
        blob: new Blob([snapshotToCsvText(snapshot)], { type: "text/csv" }),
        filename: `${stem}.csv`,
      };
    }
    const pdfBytes = await snapshotToPdfDocumentBytes(snapshot);
    return {
      blob: new Blob([pdfBytes as BlobPart], { type: "application/pdf" }),
      filename: `${stem}.pdf`,
    };
  }

  if (url === "/api/sync/export") {
    const parsed = syncExportSchema.parse(body);
    const payload: FlSyncPayload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      sourceDevice: "phone-pwa",
      userProfile: {
        userId: profile.userId,
        primaryCurrency: profile.primaryCurrency,
        usdInrRateMinor: profile.usdInrRateMinor,
      },
      data: store,
    };
    const encrypted = await encryptSyncEnvelope(payload, parsed.passphrase);
    const stamp = new Date().toISOString().slice(0, 10);
    return {
      blob: new Blob([encrypted], { type: "application/json" }),
      filename: `finledger-sync-${stamp}.flsync`,
    };
  }

  apiError("Download endpoint not supported", 404);
}
