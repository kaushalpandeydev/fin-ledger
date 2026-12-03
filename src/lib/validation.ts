import { z } from "zod";

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const currencySchema = z.enum(["INR", "USD"]);

export const signupSchema = z
  .object({
    userId: z
      .string()
      .trim()
      .min(3, "User ID must be at least 3 characters")
      .max(40)
      .regex(/^[a-zA-Z0-9_.-]+$/, "Use letters, numbers, _, ., or - only"),
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
  })
  .strict();

export const signinSchema = z
  .object({
    userId: z.string().trim().min(1).max(40),
    password: z.string().min(1).max(128),
  })
  .strict();

export const recoverSchema = z
  .object({
    userId: z.string().trim().min(1).max(40),
    recoveryKey: z.string().trim().min(8).max(64),
    newPassword: z.string().min(8).max(128),
  })
  .strict();

export const accountCategorySchema = z.enum([
  "bank_checking",
  "bank_savings",
  "credit_card",
  "fixed_deposit",
  "recurring_deposit",
  "debt_mf",
  "ppf_epf",
  "cash",
  "brokerage",
]);

export const createAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    category: accountCategorySchema,
    institution: z.string().trim().max(80).default(""),
    currency: currencySchema.default("INR"),
    balance: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
    interestRatePct: z.number().finite().min(0).max(100).default(0),
    maturityDate: isoDateSchema.nullable().optional(),
    visibility: z.enum(["personal", "shared"]).default("personal"),
  })
  .strict();

export const updateAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    institution: z.string().trim().max(80).optional(),
    balance: z.number().finite().min(-1_000_000_000).max(1_000_000_000).optional(),
    interestRatePct: z.number().finite().min(0).max(100).optional(),
    maturityDate: isoDateSchema.nullable().optional(),
    isArchived: z.boolean().optional(),
  })
  .strict();

export const entryTypeSchema = z.enum([
  "expense",
  "salary_credit",
  "adjustment",
  "expense_refund",
  "saving",
  "transfer",
]);

export const createTransactionSchema = z
  .object({
    entryType: entryTypeSchema,
    amount: z.number().finite().positive("Amount must be greater than 0").max(1_000_000_000),
    currency: currencySchema.default("INR"),
    occurredAt: isoDateSchema,
    sourceAccountId: z.string().uuid().nullable().optional(),
    destinationAccountId: z.string().uuid().nullable().optional(),
    categoryId: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(240).default(""),
    visibility: z.enum(["personal", "shared"]).default("personal"),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.entryType === "expense" && !val.sourceAccountId) {
      ctx.addIssue({ code: "custom", message: "Expense requires a source account", path: ["sourceAccountId"] });
    }
    if (
      (val.entryType === "salary_credit" ||
        val.entryType === "adjustment" ||
        val.entryType === "expense_refund") &&
      !val.destinationAccountId
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          val.entryType === "salary_credit"
            ? "Salary credit requires a destination bank account"
            : "Destination account is required",
        path: ["destinationAccountId"],
      });
    }
    if (val.entryType === "transfer" || val.entryType === "saving") {
      if (!val.sourceAccountId) {
        ctx.addIssue({ code: "custom", message: "Source account is required", path: ["sourceAccountId"] });
      }
      if (!val.destinationAccountId) {
        ctx.addIssue({ code: "custom", message: "Destination account is required", path: ["destinationAccountId"] });
      }
      if (val.sourceAccountId && val.destinationAccountId && val.sourceAccountId === val.destinationAccountId) {
        ctx.addIssue({
          code: "custom",
          message: "Source and destination accounts must be different",
          path: ["destinationAccountId"],
        });
      }
    }
  });

export const updateTransactionSchema = z
  .object({
    entryType: z.enum(["salary_credit", "adjustment", "expense_refund"]).optional(),
    categoryId: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(240).optional(),
  })
  .strict();

export const assetClassSchema = z.enum(["mutual_fund", "indian_stock", "us_stock", "company_rsu"]);

export const createHoldingSchema = z
  .object({
    assetClass: assetClassSchema,
    symbol: z.string().trim().max(32).default(""),
    name: z.string().trim().min(1, "Asset name is required").max(100),
    platform: z.string().trim().max(60).default(""),
    currency: currencySchema.default("INR"),
    valuationMode: z.enum(["amount", "units"]).default("amount"),
    investedAmount: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    currentValue: z.number().finite().nonnegative().max(1_000_000_000).nullable().optional(),
    units: z.number().finite().nonnegative().max(1_000_000_000).default(0),
    avgBuyPrice: z.number().finite().nonnegative().max(1_000_000_000).default(0),
    currentPrice: z.number().finite().nonnegative().max(1_000_000_000).default(0),
    vestedUnits: z.number().finite().nonnegative().max(1_000_000_000).default(0),
    unvestedUnits: z.number().finite().nonnegative().max(1_000_000_000).default(0),
    linkedAccountId: z.string().uuid().nullable().optional(),
    sourceAccountId: z.string().uuid().nullable().optional(),
    occurredAt: isoDateSchema.optional(),
    lastPricedAt: isoDateSchema.optional(),
    visibility: z.enum(["personal", "shared"]).default("personal"),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.valuationMode === "amount" && val.investedAmount === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Investment amount is required",
        path: ["investedAmount"],
      });
    }
  });

export const updateHoldingSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    symbol: z.string().trim().max(32).optional(),
    investedAmount: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    currentValue: z.number().finite().nonnegative().max(1_000_000_000).nullable().optional(),
    units: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    avgBuyPrice: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    currentPrice: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    vestedUnits: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    unvestedUnits: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    platform: z.string().trim().max(60).optional(),
    lastPricedAt: isoDateSchema.optional(),
  })
  .strict();

export const createContributionSchema = z
  .object({
    contributionType: z.enum(["sip", "lumpsum"]).default("sip"),
    amount: z.number().finite().positive("Installment amount must be greater than 0").max(1_000_000_000),
    occurredAt: isoDateSchema,
    sourceAccountId: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(240).default(""),
  })
  .strict();

export const goalLinkInputSchema = z
  .object({
    targetType: z.enum(["account", "holding"]),
    accountId: z.string().uuid().nullable().optional(),
    holdingId: z.string().uuid().nullable().optional(),
    allocationPct: z.number().int().min(1).max(100).default(100),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.targetType === "account" && !val.accountId) {
      ctx.addIssue({ code: "custom", message: "accountId is required for account link", path: ["accountId"] });
    }
    if (val.targetType === "holding" && !val.holdingId) {
      ctx.addIssue({ code: "custom", message: "holdingId is required for holding link", path: ["holdingId"] });
    }
  });

export const createGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    targetAmount: z.number().finite().positive().max(1_000_000_000),
    currency: currencySchema.default("INR"),
    targetDate: isoDateSchema,
    category: z.string().trim().min(1).max(40).default("General"),
    links: z.array(goalLinkInputSchema).max(20).default([]),
    visibility: z.enum(["personal", "shared"]).default("personal"),
  })
  .strict();

export const updateGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    targetAmount: z.number().finite().positive().max(1_000_000_000).optional(),
    targetDate: isoDateSchema.optional(),
    category: z.string().trim().min(1).max(40).optional(),
    links: z.array(goalLinkInputSchema).max(20).optional(),
  })
  .strict();

export const updateSettingsSchema = z
  .object({
    primaryCurrency: currencySchema.optional(),
    usdInrRate: z.number().finite().positive().max(1000).optional(),
    shareMode: z.enum(["full", "partial", "revoked"]).optional(),
    permissions: z
      .object({
        myInvestments: z.enum(["none", "read", "write"]).optional(),
        sharedInvestments: z.enum(["none", "read", "write"]).optional(),
        sharedGoals: z.enum(["none", "read", "write"]).optional(),
        expenses: z.enum(["none", "shared_only", "full"]).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const exportRequestSchema = z
  .object({
    fromDate: isoDateSchema,
    toDate: isoDateSchema,
    format: z.enum(["json", "csv", "pdf"]),
  })
  .strict();

export const createCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    kind: z.enum(["expense", "income"]),
    monthlyBudget: z.number().finite().nonnegative().max(1_000_000_000).default(0),
  })
  .strict();

export const syncExportSchema = z
  .object({
    passphrase: z.string().min(4, "Sync passphrase must be at least 4 characters").max(128),
  })
  .strict();

export const syncPreviewSchema = z
  .object({
    fileContent: z.string().min(10).max(20_000_000),
    passphrase: z.string().min(4).max(128),
  })
  .strict();

export const syncCommitSchema = z
  .object({
    fileContent: z.string().min(10).max(20_000_000),
    passphrase: z.string().min(4).max(128),
    selectedKeys: z.array(z.string().min(3).max(120)).max(50_000),
  })
  .strict();

export const yearMonthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, "Month must be YYYY-MM");

export const reportsQuerySchema = z
  .object({
    mode: z.enum(["month", "range", "all"]).default("month"),
    month: yearMonthSchema.optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
    investmentScope: z.enum(["filtered", "all"]).default("filtered"),
    expenseScope: z.enum(["filtered", "all"]).default("filtered"),
    compareMode: z.enum(["none", "previous", "month", "past_aggregate"]).default("none"),
    compareMonth: yearMonthSchema.optional(),
    pastAggregateStat: z.enum(["avg", "total"]).default("avg"),
    expenseCategoryId: z.string().trim().max(64).optional(),
  })
  .strict();
