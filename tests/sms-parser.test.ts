import { describe, expect, it } from "vitest";
import { parseQuickHashPayload, parseSmsTextBatch, splitSmsMessages } from "@/lib/core/sms-parser";

const ACCOUNTS = [
  { id: "acct-hdfc", name: "HDFC Salary", institution: "HDFC 1234", category: "bank_savings" },
  { id: "acct-icici", name: "ICICI Sapphiro", institution: "ICICI **4321", category: "credit_card" },
  { id: "acct-sbi", name: "SBI Savings", institution: "SBI 9876", category: "bank_checking" },
];

const CATEGORIES = [
  { id: "cat-food", name: "Food & Dining", kind: "expense" },
  { id: "cat-shop", name: "Shopping", kind: "expense" },
  { id: "cat-groc", name: "Groceries", kind: "expense" },
  { id: "cat-sal", name: "Salary", kind: "income" },
];

describe("SMS Batch Parser & iPhone Shortcut Hash Parser", () => {
  it("parses multiple missed Indian Bank/UPI SMS messages accurately", () => {
    const batch = [
      "Rs 450.00 debited from HDFC Bank A/c XX1234 on 03-12-26 to Swiggy via UPI Ref 123456",
      "INR 1,299.50 spent using ICICI Card **4321 at Amazon on 02-12-2026",
      "Your SBI A/c *9876 is credited by Rs 85,000.00 on 01 Dec 2026 toward Salary",
      "Sent Rs.220.00 from HDFC Bank A/c *1234 to Blinkit groceries",
      "Amt Sent Rs 900.00 via UPI from SBI XX9876 to Metro Card",
    ].join("\n\n");

    const chunks = splitSmsMessages(batch);
    expect(chunks.length).toBe(5);

    const parsed = parseSmsTextBatch(batch, ACCOUNTS, CATEGORIES, []);
    expect(parsed.length).toBe(5);

    expect(parsed[0]).toMatchObject({
      entryType: "expense",
      amount: 450,
      occurredAt: "2026-12-03",
      sourceAccountId: "acct-hdfc",
      categoryId: "cat-food",
      isDuplicate: false,
    });

    expect(parsed[1]).toMatchObject({
      entryType: "expense",
      amount: 1299.5,
      occurredAt: "2026-12-02",
      sourceAccountId: "acct-icici",
      categoryId: "cat-shop",
    });

    expect(parsed[2]).toMatchObject({
      entryType: "salary_credit",
      amount: 85000,
      occurredAt: "2026-12-01",
      sourceAccountId: null,
      destinationAccountId: "acct-sbi",
      categoryId: "cat-sal",
    });

    expect(parsed[3]).toMatchObject({
      entryType: "expense",
      amount: 220,
      sourceAccountId: "acct-hdfc",
      categoryId: "cat-groc",
    });
  });

  it("flags possible duplicates when amount, date, and bank match existing ledger entries", () => {
    const existing = [
      {
        occurredAt: "2026-12-03",
        amountMinor: 45000,
        sourceAccountId: "acct-hdfc",
        destinationAccountId: null,
      },
    ];

    const parsed = parseSmsTextBatch(
      "Rs 450.00 debited from HDFC A/c XX1234 on 03-12-26 at Swiggy",
      ACCOUNTS,
      CATEGORIES,
      existing
    );

    expect(parsed).toHaveLength(1);
    expect(parsed[0].isDuplicate).toBe(true);
  });

  it("parses #quick= URL fragments with either raw sms text or structured JSON", () => {
    const smsPayload = encodeURIComponent(
      JSON.stringify({
        sms: "INR 640 debited from HDFC A/c XX1234 on 2026-12-03 to Zomato",
      })
    );
    const fromSms = parseQuickHashPayload(`#quick=${smsPayload}`, ACCOUNTS, CATEGORIES, []);
    expect(fromSms).toHaveLength(1);
    expect(fromSms[0].amount).toBe(640);
    expect(fromSms[0].sourceAccountId).toBe("acct-hdfc");
    expect(fromSms[0].categoryId).toBe("cat-food");

    const batchJson = btoa(
      JSON.stringify([
        { entryType: "expense", amount: 300, bankHint: "HDFC 1234", note: "Coffee" },
        { entryType: "expense", amount: 1200, bankHint: "ICICI 4321", note: "Uber ride" },
      ])
    );
    const fromBatch = parseQuickHashPayload(`#batch=${batchJson}`, ACCOUNTS, CATEGORIES, []);
    expect(fromBatch).toHaveLength(2);
    expect(fromBatch[0].sourceAccountId).toBe("acct-hdfc");
    expect(fromBatch[1].sourceAccountId).toBe("acct-icici");
  });
});
