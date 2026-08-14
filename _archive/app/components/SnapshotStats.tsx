"use client";

import { useEffect, useState } from "react";

type PriceResponse = {
  symbol: string;
  currency: string;
  price: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
};

type FinancialsResponse = {
  ttm: {
    metrics: {
      epsDiluted: number | null;
      ebitda: number | null;
      cash: number | null;
      debt: number | null;
      sharesOutstanding: number | null;
    };
  } | null;
};

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export default function SnapshotStats({ symbol }: { symbol: string }) {
  const [price, setPrice] = useState<PriceResponse | null>(null);
  const [financials, setFinancials] = useState<FinancialsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPrice(null);
    setFinancials(null);

    Promise.all([
      fetch(`${API_BASE}/api/stocks/${symbol}/price`).then((r) => (r.ok ? r.json() : null)),
      fetch(`${API_BASE}/api/stocks/${symbol}/financials`).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([priceBody, financialsBody]) => {
        if (cancelled) return;
        setPrice(priceBody);
        setFinancials(financialsBody);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl bg-surface-muted" />
        ))}
      </div>
    );
  }

  const ttm = financials?.ttm?.metrics;
  const marketCap = price && ttm?.sharesOutstanding ? price.price * ttm.sharesOutstanding : null;
  const peRatio = price && ttm?.epsDiluted ? price.price / ttm.epsDiluted : null;
  const enterpriseValue =
    marketCap != null ? marketCap + (ttm?.debt || 0) - (ttm?.cash || 0) : null;
  const evToEbitda = enterpriseValue != null && ttm?.ebitda ? enterpriseValue / ttm.ebitda : null;

  const tiles = [
    { label: "Price", value: price ? usd.format(price.price) : "—" },
    {
      label: "52-Week Range",
      value: price ? `${usd.format(price.fiftyTwoWeekLow)} – ${usd.format(price.fiftyTwoWeekHigh)}` : "—",
    },
    { label: "Market Cap", value: marketCap != null ? usdCompact.format(marketCap) : "—" },
    { label: "P/E (TTM)", value: peRatio != null && peRatio > 0 ? `${ratio.format(peRatio)}x` : "—" },
    {
      label: "EV/EBITDA (TTM)",
      value: evToEbitda != null && evToEbitda > 0 ? `${ratio.format(evToEbitda)}x` : "—",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-xl border border-border bg-surface px-4 py-3">
          <p className="text-xs text-muted">{t.label}</p>
          <p className="mt-1 text-xl font-semibold text-foreground">{t.value}</p>
        </div>
      ))}
    </div>
  );
}
