import { formatCurrency, type CurrencyCode } from "@/lib/money";
import { convertAmountBetweenCurrencies, type VaultStoreSnapshot } from "./accounting";

export type FlSyncPayload = {
  schemaVersion: 1;
  exportedAt: string;
  sourceDevice: "mac-docker" | "phone-pwa";
  userProfile: {
    userId: string;
    primaryCurrency: "INR" | "USD";
    usdInrRateMinor: number;
  };
  data: VaultStoreSnapshot;
};

export type SyncEntityType =
  | "category"
  | "account"
  | "holding"
  | "transaction"
  | "contribution"
  | "goal";

export type SyncDiffAction = "add" | "update" | "skip";

export type SyncDiffItem = {
  key: string;
  entityType: SyncEntityType;
  id: string;
  action: SyncDiffAction;
  title: string;
  detail: string;
  beforeSummary?: string;
  afterSummary?: string;
  selectedByDefault: boolean;
};

export type AccountBalanceImpact = {
  accountId: string;
  accountName: string;
  currency: CurrencyCode;
  currentBalanceMinor: number;
  projectedBalanceMinor: number;
  deltaMinor: number;
};

export type SyncPreviewResult = {
  sourceDevice: string;
  exportedAt: string;
  sourceUserId: string;
  summary: { add: number; update: number; skip: number };
  items: SyncDiffItem[];
  balanceImpacts: AccountBalanceImpact[];
  categoryRemap: Record<string, string>;
};

export function buildCategoryRemap(
  localStore: VaultStoreSnapshot,
  incoming: FlSyncPayload
): Record<string, string> {
  const localById = new Set(localStore.categories.map((c) => c.id));
  const localByKey = new Map(
    localStore.categories.map((c) => [`${c.kind}:${c.name.trim().toLowerCase()}`, c.id])
  );
  const remap: Record<string, string> = {};
  for (const cat of incoming.data.categories) {
    if (!localById.has(cat.id)) {
      const matchedId = localByKey.get(`${cat.kind}:${cat.name.trim().toLowerCase()}`);
      if (matchedId) {
        remap[cat.id] = matchedId;
      }
    }
  }
  return remap;
}

export function buildSyncPreview(
  localStore: VaultStoreSnapshot,
  incoming: FlSyncPayload,
  usdInrRateMinor: number
): SyncPreviewResult {
  const items: SyncDiffItem[] = [];
  const categoryRemap = buildCategoryRemap(localStore, incoming);

  const localCatIds = new Set(localStore.categories.map((c) => c.id));
  for (const c of incoming.data.categories) {
    if (localCatIds.has(c.id) || categoryRemap[c.id]) {
      items.push({
        key: `category:${c.id}`,
        entityType: "category",
        id: c.id,
        action: "skip",
        title: c.name,
        detail: `${c.kind} category (already exists)`,
        selectedByDefault: false,
      });
    } else {
      items.push({
        key: `category:${c.id}`,
        entityType: "category",
        id: c.id,
        action: "add",
        title: c.name,
        detail: `New ${c.kind} category`,
        selectedByDefault: true,
      });
    }
  }

  const localAcctMap = new Map(localStore.accounts.map((a) => [a.id, a]));
  for (const a of incoming.data.accounts) {
    const existing = localAcctMap.get(a.id);
    if (!existing) {
      items.push({
        key: `account:${a.id}`,
        entityType: "account",
        id: a.id,
        action: "add",
        title: a.name,
        detail: `${a.category.replace("_", " ")} • Opening ${formatCurrency(a.balanceMinor, a.currency as CurrencyCode)}`,
        selectedByDefault: true,
      });
    } else if (
      existing.name !== a.name ||
      existing.institution !== a.institution ||
      existing.interestRateBps !== a.interestRateBps ||
      existing.maturityDate !== a.maturityDate ||
      existing.isArchived !== a.isArchived
    ) {
      items.push({
        key: `account:${a.id}`,
        entityType: "account",
        id: a.id,
        action: "update",
        title: a.name,
        detail: "Account metadata updated",
        beforeSummary: `${existing.name} (${existing.interestRateBps / 100}%)`,
        afterSummary: `${a.name} (${a.interestRateBps / 100}%)`,
        selectedByDefault: true,
      });
    } else {
      items.push({
        key: `account:${a.id}`,
        entityType: "account",
        id: a.id,
        action: "skip",
        title: a.name,
        detail: "Account already synced",
        selectedByDefault: false,
      });
    }
  }

  const localHoldMap = new Map(localStore.holdings.map((h) => [h.id, h]));
  for (const h of incoming.data.holdings) {
    const existing = localHoldMap.get(h.id);
    if (!existing) {
      items.push({
        key: `holding:${h.id}`,
        entityType: "holding",
        id: h.id,
        action: "add",
        title: h.name,
        detail: `${h.assetClass.replace("_", " ")} • Invested ${formatCurrency(h.investedAmountMinor, h.currency as CurrencyCode)}`,
        selectedByDefault: true,
      });
    } else if (
      existing.currentValueMinor !== h.currentValueMinor ||
      existing.name !== h.name ||
      existing.platform !== h.platform
    ) {
      const beforeVal =
        existing.currentValueMinor !== null
          ? formatCurrency(existing.currentValueMinor, existing.currency as CurrencyCode)
          : "Not set";
      const afterVal =
        h.currentValueMinor !== null
          ? formatCurrency(h.currentValueMinor, h.currency as CurrencyCode)
          : "Not set";
      items.push({
        key: `holding:${h.id}`,
        entityType: "holding",
        id: h.id,
        action: "update",
        title: h.name,
        detail: "Market price / holding details updated",
        beforeSummary: beforeVal,
        afterSummary: afterVal,
        selectedByDefault: h.updatedAt >= existing.updatedAt,
      });
    } else {
      items.push({
        key: `holding:${h.id}`,
        entityType: "holding",
        id: h.id,
        action: "skip",
        title: h.name,
        detail: "Holding already synced",
        selectedByDefault: false,
      });
    }
  }

  const localTxIds = new Set(localStore.transactions.map((t) => t.id));
  const allAccountsById = new Map<string, { name: string; currency: CurrencyCode; balanceMinor: number }>();
  for (const a of localStore.accounts) {
    allAccountsById.set(a.id, {
      name: a.name,
      currency: a.currency as CurrencyCode,
      balanceMinor: a.balanceMinor,
    });
  }
  for (const a of incoming.data.accounts) {
    if (!allAccountsById.has(a.id)) {
      allAccountsById.set(a.id, {
        name: a.name,
        currency: a.currency as CurrencyCode,
        balanceMinor: a.balanceMinor,
      });
    }
  }

  const deltaByAccount = new Map<string, number>();

  for (const t of incoming.data.transactions) {
    const srcName = t.sourceAccountId ? allAccountsById.get(t.sourceAccountId)?.name : null;
    const dstName = t.destinationAccountId ? allAccountsById.get(t.destinationAccountId)?.name : null;
    const flow = srcName && dstName ? `${srcName} → ${dstName}` : srcName || dstName || "—";

    if (localTxIds.has(t.id)) {
      items.push({
        key: `transaction:${t.id}`,
        entityType: "transaction",
        id: t.id,
        action: "skip",
        title: `${t.occurredAt} • ${t.note || t.entryType.replace("_", " ")}`,
        detail: `${formatCurrency(t.amountMinor, t.currency as CurrencyCode)} • ${flow} (Duplicate)`,
        selectedByDefault: false,
      });
    } else {
      items.push({
        key: `transaction:${t.id}`,
        entityType: "transaction",
        id: t.id,
        action: "add",
        title: `${t.occurredAt} • ${t.note || t.entryType.replace("_", " ")}`,
        detail: `${t.entryType.replace("_", " ")} • ${formatCurrency(t.amountMinor, t.currency as CurrencyCode)} • ${flow}`,
        selectedByDefault: true,
      });

      if (t.sourceAccountId && ["expense", "transfer", "saving"].includes(t.entryType)) {
        const acct = allAccountsById.get(t.sourceAccountId);
        if (acct) {
          const delta = convertAmountBetweenCurrencies(
            t.amountMinor,
            t.currency as CurrencyCode,
            acct.currency,
            usdInrRateMinor
          );
          deltaByAccount.set(t.sourceAccountId, (deltaByAccount.get(t.sourceAccountId) ?? 0) - delta);
        }
      }
      if (t.destinationAccountId && ["salary_credit", "transfer", "saving"].includes(t.entryType)) {
        const acct = allAccountsById.get(t.destinationAccountId);
        if (acct) {
          const delta = convertAmountBetweenCurrencies(
            t.amountMinor,
            t.currency as CurrencyCode,
            acct.currency,
            usdInrRateMinor
          );
          deltaByAccount.set(t.destinationAccountId, (deltaByAccount.get(t.destinationAccountId) ?? 0) + delta);
        }
      }
    }
  }

  const localContribIds = new Set(localStore.contributions.map((c) => c.id));
  const incomingHoldName = new Map(
    [...localStore.holdings, ...incoming.data.holdings].map((h) => [h.id, h.name])
  );
  for (const c of incoming.data.contributions) {
    const hName = incomingHoldName.get(c.holdingId) || "Investment";
    if (localContribIds.has(c.id)) {
      items.push({
        key: `contribution:${c.id}`,
        entityType: "contribution",
        id: c.id,
        action: "skip",
        title: `${c.occurredAt} • ${c.contributionType.toUpperCase()} — ${hName}`,
        detail: `${formatCurrency(c.amountMinor, c.currency as CurrencyCode)} (Duplicate)`,
        selectedByDefault: false,
      });
    } else {
      items.push({
        key: `contribution:${c.id}`,
        entityType: "contribution",
        id: c.id,
        action: "add",
        title: `${c.occurredAt} • ${c.contributionType.toUpperCase()} — ${hName}`,
        detail: `Installment ${formatCurrency(c.amountMinor, c.currency as CurrencyCode)}`,
        selectedByDefault: true,
      });
    }
  }

  const localGoalMap = new Map(localStore.goals.map((g) => [g.id, g]));
  for (const g of incoming.data.goals) {
    const existing = localGoalMap.get(g.id);
    if (!existing) {
      items.push({
        key: `goal:${g.id}`,
        entityType: "goal",
        id: g.id,
        action: "add",
        title: g.name,
        detail: `Target ${formatCurrency(g.targetAmountMinor, g.currency as CurrencyCode)} by ${g.targetDate}`,
        selectedByDefault: true,
      });
    } else if (
      existing.name !== g.name ||
      existing.targetAmountMinor !== g.targetAmountMinor ||
      existing.targetDate !== g.targetDate
    ) {
      items.push({
        key: `goal:${g.id}`,
        entityType: "goal",
        id: g.id,
        action: "update",
        title: g.name,
        detail: "Goal target updated",
        beforeSummary: formatCurrency(existing.targetAmountMinor, existing.currency as CurrencyCode),
        afterSummary: formatCurrency(g.targetAmountMinor, g.currency as CurrencyCode),
        selectedByDefault: true,
      });
    } else {
      items.push({
        key: `goal:${g.id}`,
        entityType: "goal",
        id: g.id,
        action: "skip",
        title: g.name,
        detail: "Goal already synced",
        selectedByDefault: false,
      });
    }
  }

  const balanceImpacts: AccountBalanceImpact[] = [];
  for (const [accountId, deltaMinor] of deltaByAccount.entries()) {
    const acct = allAccountsById.get(accountId);
    if (!acct || deltaMinor === 0) continue;
    balanceImpacts.push({
      accountId,
      accountName: acct.name,
      currency: acct.currency,
      currentBalanceMinor: acct.balanceMinor,
      projectedBalanceMinor: acct.balanceMinor + deltaMinor,
      deltaMinor,
    });
  }

  const summary = {
    add: items.filter((i) => i.action === "add").length,
    update: items.filter((i) => i.action === "update").length,
    skip: items.filter((i) => i.action === "skip").length,
  };

  return {
    sourceDevice: incoming.sourceDevice,
    exportedAt: incoming.exportedAt,
    sourceUserId: incoming.userProfile.userId,
    summary,
    items,
    balanceImpacts,
    categoryRemap,
  };
}
