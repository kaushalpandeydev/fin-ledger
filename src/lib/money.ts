export type CurrencyCode = "INR" | "USD";

export function toMinorUnits(amount: number): number {
  return Math.round(amount * 100);
}

export function fromMinorUnits(minor: number): number {
  return minor / 100;
}

export function toMicroUnits(qty: number): number {
  return Math.round(qty * 1_000_000);
}

export function fromMicroUnits(micro: number): number {
  return micro / 1_000_000;
}

export function convertToInrMinor(
  amountMinor: number,
  currency: CurrencyCode,
  usdInrRateMinor: number
): number {
  if (currency === "INR") return amountMinor;
  return Math.round((amountMinor * usdInrRateMinor) / 100);
}

export function formatCurrency(minor: number, currency: CurrencyCode = "INR"): string {
  const val = minor / 100;
  const formatted = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: Math.abs(val % 1) > 0.001 ? 2 : 0,
  }).format(Math.abs(val));
  return minor < 0 ? `-${formatted}` : formatted;
}
