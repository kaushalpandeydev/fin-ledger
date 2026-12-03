import { convertToInrMinor, fromMicroUnits, type CurrencyCode } from "./money";

export type HoldingLike = {
  assetClass: string;
  currency: string;
  valuationMode: string;
  investedAmountMinor: number;
  currentValueMinor: number | null;
  unitsMicro: number;
  avgBuyPriceMinor: number;
  currentPriceMinor: number;
  vestedUnitsMicro: number;
};

export function computeHoldingTotals(holding: HoldingLike, usdInrRateMinor: number) {
  const currency = holding.currency as CurrencyCode;

  if (holding.valuationMode === "amount") {
    const costNativeMinor = holding.investedAmountMinor;
    const hasMarketValue = holding.currentValueMinor !== null;
    const effectiveNativeMinor = holding.currentValueMinor ?? holding.investedAmountMinor;
    const costInrMinor = convertToInrMinor(costNativeMinor, currency, usdInrRateMinor);
    const effectiveInrMinor = convertToInrMinor(effectiveNativeMinor, currency, usdInrRateMinor);
    const currentNativeMinor = holding.currentValueMinor;
    const currentInrMinor =
      holding.currentValueMinor !== null
        ? convertToInrMinor(holding.currentValueMinor, currency, usdInrRateMinor)
        : null;
    const pnlInrMinor = hasMarketValue && currentInrMinor !== null ? currentInrMinor - costInrMinor : null;
    const pnlPct =
      pnlInrMinor !== null && costInrMinor > 0
        ? Math.round((pnlInrMinor / costInrMinor) * 1000) / 10
        : null;

    return {
      hasMarketValue,
      costNativeMinor,
      costInrMinor,
      currentNativeMinor,
      currentInrMinor,
      effectiveNativeMinor,
      effectiveInrMinor,
      pnlInrMinor,
      pnlPct,
    };
  }

  const effectiveUnits =
    holding.assetClass === "company_rsu"
      ? fromMicroUnits(holding.vestedUnitsMicro)
      : fromMicroUnits(holding.unitsMicro);
  const costNativeMinor = Math.round(effectiveUnits * holding.avgBuyPriceMinor);
  const currentNativeMinor = Math.round(effectiveUnits * holding.currentPriceMinor);
  const costInrMinor = convertToInrMinor(costNativeMinor, currency, usdInrRateMinor);
  const currentInrMinor = convertToInrMinor(currentNativeMinor, currency, usdInrRateMinor);
  const pnlInrMinor = currentInrMinor - costInrMinor;
  const pnlPct = costInrMinor > 0 ? Math.round((pnlInrMinor / costInrMinor) * 1000) / 10 : 0;

  return {
    hasMarketValue: true,
    costNativeMinor,
    costInrMinor,
    currentNativeMinor,
    currentInrMinor,
    effectiveNativeMinor: currentNativeMinor,
    effectiveInrMinor: currentInrMinor,
    pnlInrMinor,
    pnlPct,
  };
}
