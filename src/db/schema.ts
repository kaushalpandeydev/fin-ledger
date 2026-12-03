import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    passwordHash: text("password_hash").notNull(),
    primaryCurrency: text("primary_currency").notNull().default("INR"),
    usdInrRateMinor: integer("usd_inr_rate_minor").notNull().default(8400),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("users_user_id_idx").on(t.userId)]
);

export const partnerLinks = sqliteTable(
  "partner_links",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    partnerUserId: text("partner_user_id").references(() => users.id, { onDelete: "set null" }),
    shareMode: text("share_mode").notNull().default("revoked"),
    permissionsJson: text("permissions_json").notNull().default("{}"),
    status: text("status").notNull().default("inactive"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [uniqueIndex("partner_links_owner_idx").on(t.ownerUserId)]
);

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    visibility: text("visibility").notNull().default("personal"),
    name: text("name").notNull(),
    category: text("category").notNull(),
    institution: text("institution").notNull().default(""),
    currency: text("currency").notNull().default("INR"),
    balanceMinor: integer("balance_minor").notNull().default(0),
    interestRateBps: integer("interest_rate_bps").notNull().default(0),
    maturityDate: text("maturity_date"),
    isArchived: integer("is_archived").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("accounts_owner_cat_idx").on(t.ownerId, t.category)]
);

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    monthlyBudgetMinor: integer("monthly_budget_minor").notNull().default(0),
  },
  (t) => [index("categories_owner_idx").on(t.ownerId)]
);

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    visibility: text("visibility").notNull().default("personal"),
    entryType: text("entry_type").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull().default("INR"),
    occurredAt: text("occurred_at").notNull(),
    sourceAccountId: text("source_account_id").references(() => accounts.id, { onDelete: "restrict" }),
    destinationAccountId: text("destination_account_id").references(() => accounts.id, { onDelete: "restrict" }),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("tx_owner_date_idx").on(t.ownerId, t.occurredAt),
    index("tx_owner_type_date_idx").on(t.ownerId, t.entryType, t.occurredAt),
  ]
);

export const holdings = sqliteTable(
  "holdings",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    visibility: text("visibility").notNull().default("personal"),
    assetClass: text("asset_class").notNull(),
    symbol: text("symbol").notNull().default(""),
    name: text("name").notNull(),
    platform: text("platform").notNull().default(""),
    currency: text("currency").notNull().default("INR"),
    valuationMode: text("valuation_mode").notNull().default("amount"),
    investedAmountMinor: integer("invested_amount_minor").notNull().default(0),
    currentValueMinor: integer("current_value_minor"),
    unitsMicro: integer("units_micro").notNull().default(0),
    avgBuyPriceMinor: integer("avg_buy_price_minor").notNull().default(0),
    currentPriceMinor: integer("current_price_minor").notNull().default(0),
    vestedUnitsMicro: integer("vested_units_micro").notNull().default(0),
    unvestedUnitsMicro: integer("unvested_units_micro").notNull().default(0),
    linkedAccountId: text("linked_account_id").references(() => accounts.id, { onDelete: "set null" }),
    lastPricedAt: text("last_priced_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("holdings_owner_class_idx").on(t.ownerId, t.assetClass)]
);

export const investmentContributions = sqliteTable(
  "investment_contributions",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    holdingId: text("holding_id")
      .notNull()
      .references(() => holdings.id, { onDelete: "cascade" }),
    contributionType: text("contribution_type").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull().default("INR"),
    occurredAt: text("occurred_at").notNull(),
    sourceAccountId: text("source_account_id").references(() => accounts.id, { onDelete: "set null" }),
    transactionId: text("transaction_id").references(() => transactions.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("inv_contrib_owner_date_idx").on(t.ownerId, t.occurredAt),
    index("inv_contrib_holding_date_idx").on(t.holdingId, t.occurredAt),
  ]
);

export const goals = sqliteTable(
  "goals",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    visibility: text("visibility").notNull().default("personal"),
    name: text("name").notNull(),
    targetAmountMinor: integer("target_amount_minor").notNull(),
    currency: text("currency").notNull().default("INR"),
    targetDate: text("target_date").notNull(),
    category: text("category").notNull().default("General"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("goals_owner_idx").on(t.ownerId)]
);

export const goalLinks = sqliteTable(
  "goal_links",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    accountId: text("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    holdingId: text("holding_id").references(() => holdings.id, { onDelete: "cascade" }),
    allocationPct: integer("allocation_pct").notNull().default(100),
  },
  (t) => [index("goal_links_goal_idx").on(t.goalId)]
);
