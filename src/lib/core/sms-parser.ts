export type QuickPrefillDraft = {
  entryType: "expense" | "salary_credit" | "saving" | "transfer";
  amount: number | null;
  currency: "INR" | "USD";
  occurredAt: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  categoryId: string | null;
  note: string;
  bankHint: string;
  isDuplicate: boolean;
  rawText?: string;
};

type AccountRef = { id: string; name: string; institution?: string; category: string };
type CategoryRef = { id: string; name: string; kind: string };
type TxRef = { occurredAt: string; amountMinor: number; sourceAccountId: string | null; destinationAccountId: string | null };

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseDateFromSms(text: string): string {
  const isoMatch = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) return isoMatch[0];

  const numMatch = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/);
  if (numMatch) {
    const dd = numMatch[1].padStart(2, "0");
    const mm = numMatch[2].padStart(2, "0");
    const yy = numMatch[3].length === 2 ? `20${numMatch[3]}` : numMatch[3];
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${yy}-${mm}-${dd}`;
    }
  }

  const alphaMatch = text.match(/\b(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})\b/);
  if (alphaMatch) {
    const dd = alphaMatch[1].padStart(2, "0");
    const mm = MONTH_MAP[alphaMatch[2].toLowerCase()];
    const yy = alphaMatch[3].length === 2 ? `20${alphaMatch[3]}` : alphaMatch[3];
    if (mm) return `${yy}-${mm}-${dd}`;
  }

  return todayIso();
}

function parseAmountFromSms(text: string): number | null {
  const currencyMatch = text.match(/(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (currencyMatch) {
    const num = Number(currencyMatch[1].replace(/,/g, ""));
    if (Number.isFinite(num) && num > 0) return num;
  }
  const byMatch = text.match(/(?:debited|credited|paid|spent|sent|received)\s+(?:by\s+)?([\d,]+(?:\.\d{1,2})?)/i);
  if (byMatch) {
    const num = Number(byMatch[1].replace(/,/g, ""));
    if (Number.isFinite(num) && num > 0) return num;
  }
  return null;
}

function detectEntryType(text: string): "expense" | "salary_credit" {
  const lower = text.toLowerCase();
  const hasDebit = /\b(debited|spent|paid|sent|withdrawn|purchase|txn of)\b/.test(lower);
  const hasCredit = /\b(credited|received|deposited|salary)\b/.test(lower);
  if (hasCredit && !hasDebit) return "salary_credit";
  return "expense";
}

function detectBankHint(text: string): string {
  const bankNames = ["HDFC", "SBI", "ICICI", "AXIS", "KOTAK", "IDFC", "INDUSIND", "YES", "BOB", "PNB"];
  const upper = text.toUpperCase();
  const foundBank = bankNames.find((b) => upper.includes(b));
  const last4Match = text.match(/(?:\*\*|XX|x{2,}|ending\s+|a\/c\s*[*xX]*)(\d{4})\b/i);
  if (foundBank && last4Match) return `${foundBank} ${last4Match[1]}`;
  if (foundBank) return foundBank;
  if (last4Match) return last4Match[1];
  return "";
}

export function matchAccountByHint(hint: string, accounts: AccountRef[]): string | null {
  if (!hint) return null;
  const tokens = hint
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;

  let bestId: string | null = null;
  let bestScore = 0;

  for (const a of accounts) {
    const hay = `${a.name} ${a.institution ?? ""}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = a.id;
    }
  }
  return bestId;
}

function guessCategoryId(text: string, entryType: string, categories: CategoryRef[]): string | null {
  const lower = text.toLowerCase();
  const kind = entryType === "salary_credit" ? "income" : "expense";
  const pool = categories.filter((c) => c.kind === kind);

  const findCat = (keyword: string) =>
    pool.find((c) => c.name.toLowerCase().includes(keyword.toLowerCase()))?.id ?? null;

  if (kind === "income") {
    if (lower.includes("salary")) return findCat("salary");
    return pool[0]?.id ?? null;
  }

  if (/\b(lic|life insurance|term plan|hdfc life|max life|icici pru)\b/.test(lower)) {
    return findCat("life insurance") ?? findCat("insurance");
  }
  if (/\b(health insurance|mediclaim|star health|niva|care health|ergo)\b/.test(lower)) {
    return findCat("health insurance") ?? findCat("insurance");
  }
  if (/\b(swiggy|zomato|cafe|starbucks|coffee|restaurant|biryani|pizza|burger|dining)\b/.test(lower)) {
    return findCat("dining");
  }
  if (/\b(bigbasket|blinkit|zepto|instamart|dmart|grocery|groceries|supermarket|milk|mart)\b/.test(lower)) {
    return findCat("grocer");
  }
  if (/\b(uber|ola|rapido|metro|irctc|petrol|diesel|fuel|hpcl|bpcl|iocl|fastag)\b/.test(lower)) {
    return findCat("transport");
  }
  if (/\b(electricity|bescom|tata power|airtel|jio|vi |broadband|act fibernet|gas|bill|recharge)\b/.test(lower)) {
    return findCat("utilit");
  }
  if (/\b(apollo|pharmacy|medplus|1mg|pharmeasy|hospital|clinic|doctor)\b/.test(lower)) {
    return findCat("health");
  }
  if (/\b(amazon|flipkart|myntra|ajio|nykaa|zudio|mall)\b/.test(lower)) {
    return findCat("shop");
  }
  if (/\b(rent|nobroker|cred rent|maintenance)\b/.test(lower)) {
    return findCat("housing");
  }
  return null;
}

function extractNote(text: string): string {
  const vpaMatch = text.match(/\b(?:to|from|at)\s+(?:VPA\s+)?([a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+|[A-Za-z0-9 &._-]{2,32})/i);
  if (vpaMatch) {
    return vpaMatch[1].trim().slice(0, 80);
  }
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.slice(0, 80);
}

export function splitSmsMessages(rawText: string): string[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const blocks = trimmed
    .split(/\n{2,}|(?=^(?:Dear|Alert|Rs\.?|INR|₹|Your\s+A\/c|Sent\s+Rs|Amt\s+Sent|HDFC|SBI|ICICI|Axis|Kotak)\b)/im)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  if (blocks.length > 0) return blocks;
  return trimmed.split(/\n+/).map((s) => s.trim()).filter(Boolean);
}

export function parseSmsTextBatch(
  rawText: string,
  accounts: AccountRef[],
  categories: CategoryRef[],
  existingTransactions: TxRef[]
): QuickPrefillDraft[] {
  const chunks = splitSmsMessages(rawText);
  const results: QuickPrefillDraft[] = [];

  for (const chunk of chunks) {
    const amount = parseAmountFromSms(chunk);
    if (amount === null) continue;

    const entryType = detectEntryType(chunk);
    const occurredAt = parseDateFromSms(chunk);
    const bankHint = detectBankHint(chunk);
    const matchedAcct = matchAccountByHint(bankHint, accounts) ?? accounts[0]?.id ?? null;
    const categoryId = guessCategoryId(chunk, entryType, categories);
    const note = extractNote(chunk);
    const amountMinor = Math.round(amount * 100);

    const isDuplicate = existingTransactions.some(
      (t) =>
        t.occurredAt === occurredAt &&
        t.amountMinor === amountMinor &&
        (!matchedAcct ||
          t.sourceAccountId === matchedAcct ||
          t.destinationAccountId === matchedAcct)
    );

    results.push({
      entryType,
      amount,
      currency: "INR",
      occurredAt,
      sourceAccountId: entryType === "salary_credit" ? null : matchedAcct,
      destinationAccountId: entryType === "salary_credit" ? matchedAcct : null,
      categoryId,
      note,
      bankHint,
      isDuplicate,
      rawText: chunk,
    });
  }

  return results;
}

export function parseQuickHashPayload(
  hash: string,
  accounts: AccountRef[],
  categories: CategoryRef[],
  existingTransactions: TxRef[]
): QuickPrefillDraft[] {
  if (!hash) return [];
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;

  if (clean.startsWith("quick=") || clean.startsWith("batch=")) {
    const isBatch = clean.startsWith("batch=");
    const rawVal = clean.slice(6);
    try {
      const decoded = decodeURIComponent(rawVal);
      let jsonStr = decoded;
      if (!decoded.startsWith("{") && !decoded.startsWith("[")) {
        const norm = decoded.replace(/-/g, "+").replace(/_/g, "/");
        jsonStr = atob(norm);
      }
      const parsed = JSON.parse(jsonStr);
      const items = isBatch && Array.isArray(parsed) ? parsed : [parsed];
      const out: QuickPrefillDraft[] = [];

      for (const item of items) {
        if (item?.sms && typeof item.sms === "string") {
          out.push(...parseSmsTextBatch(item.sms, accounts, categories, existingTransactions));
          continue;
        }
        const entryType =
          item?.entryType === "salary_credit" ||
          item?.entryType === "saving" ||
          item?.entryType === "transfer"
            ? item.entryType
            : "expense";
        const amount = Number(item?.amount);
        if (!Number.isFinite(amount) || amount <= 0) continue;
        const occurredAt =
          typeof item?.occurredAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.occurredAt)
            ? item.occurredAt
            : todayIso();
        const bankHint = typeof item?.bankHint === "string" ? item.bankHint : "";
        const note = typeof item?.note === "string" ? item.note.slice(0, 240) : "";
        const matchedAcct = matchAccountByHint(bankHint, accounts) ?? accounts[0]?.id ?? null;
        const categoryId = guessCategoryId(`${note} ${bankHint}`, entryType, categories);
        const amountMinor = Math.round(amount * 100);
        const isDuplicate = existingTransactions.some(
          (t) =>
            t.occurredAt === occurredAt &&
            t.amountMinor === amountMinor &&
            (!matchedAcct ||
              t.sourceAccountId === matchedAcct ||
              t.destinationAccountId === matchedAcct)
        );

        out.push({
          entryType,
          amount,
          currency: item?.currency === "USD" ? "USD" : "INR",
          occurredAt,
          sourceAccountId: entryType === "salary_credit" ? null : matchedAcct,
          destinationAccountId: entryType === "salary_credit" ? matchedAcct : null,
          categoryId,
          note,
          bankHint,
          isDuplicate,
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  return [];
}
