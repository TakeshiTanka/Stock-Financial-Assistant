"use client";

import { useEffect, useRef, useState } from "react";
import Sidebar, { Tab } from "@/app/components/Sidebar";
import StockSearch from "@/app/components/StockSearch";
import ComparePicker from "@/app/components/ComparePicker";
import CompanySummary from "@/app/components/CompanySummary";
import NewsFeed from "@/app/components/NewsFeed";
import SnapshotStats from "@/app/components/SnapshotStats";
import PriceChart from "@/app/components/PriceChart";
import FinancialDashboard from "@/app/components/FinancialDashboard";
import stocks from "@/app/data/stocks.json";

type Stock = { symbol: string; name: string; exchange: string };
type NewsItem = { title: string; source: string | null; link: string; publishedAt: string };

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function Home() {
  const [selected, setSelected] = useState<Stock | null>(null);
  const [peers, setPeers] = useState<Stock[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>("home");

  useEffect(() => {
    const symbol = new URLSearchParams(window.location.search).get("symbol");
    if (!symbol) return;
    const match = (stocks as Stock[]).find((s) => s.symbol === symbol.toUpperCase());
    if (match) setSelected(match);
  }, []);

  function handleSelect(stock: Stock) {
    setSelected(stock);
    setPeers([]);
    setActiveTab("home");
    window.history.pushState(null, "", `/?symbol=${stock.symbol}`);
  }

  function goHome() {
    setSelected(null);
    setPeers([]);
    setActiveTab("home");
    window.history.pushState(null, "", "/");
  }

  return (
    <div className="flex min-h-screen">
      <Sidebar activeTab={activeTab} onChange={setActiveTab} onLogoClick={goHome} />

      <div className="flex flex-1 flex-col">
        <div
          className={`border-b border-border transition-all duration-500 ease-in-out ${
            selected ? "px-8 py-4" : "flex flex-1 items-center justify-center px-8 py-24"
          }`}
        >
          <div className={`w-full transition-all duration-500 ease-in-out ${selected ? "max-w-xl" : "max-w-2xl"}`}>
            {!selected && (
              <div className="mb-8 text-center">
                <p className="mb-3 text-sm font-medium uppercase tracking-[0.18em] text-accent">
                  Search the market
                </p>
                <h1 className="font-serif text-5xl font-bold leading-tight text-foreground">
                  What company are you researching today?
                </h1>
                <p className="mt-4 text-lg text-muted">
                  Look up any publicly traded stock by ticker or company name.
                </p>
              </div>
            )}

            <div className="flex items-center gap-4">
              <div className="flex-1">
                <StockSearch onSelect={handleSelect} />
              </div>
              {selected && (
                <ComparePicker
                  primarySymbol={selected.symbol}
                  peers={peers}
                  onAdd={(stock) => setPeers((prev) => [...prev, stock])}
                  onRemove={(symbol) => setPeers((prev) => prev.filter((p) => p.symbol !== symbol))}
                />
              )}
            </div>
          </div>
        </div>

        <main className="flex-1 px-8 py-8">
          {activeTab === "news" && <MarketNewsView />}

          {activeTab === "home" &&
            (selected ? <HomeView company={selected} /> : <p className="text-sm text-muted">Search for a company above to get started.</p>)}

          {activeTab === "info" &&
            (selected ? (
              <InfoView company={selected} peers={peers} />
            ) : (
              <p className="text-sm text-muted">Search for a company above to see its financials.</p>
            ))}
        </main>
      </div>
    </div>
  );
}

function HomeView({ company }: { company: Stock }) {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`${API_BASE}/api/stocks/${company.symbol}/news?name=${encodeURIComponent(company.name)}`)
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((body) => {
        if (!cancelled) setNews(body.items || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [company.symbol, company.name]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1.8fr]">
      <section className="rounded-2xl border border-border bg-surface p-6">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-accent">
          {company.symbol} · {company.exchange}
        </p>
        <h2 className="mt-1 font-serif text-3xl font-bold text-foreground">{company.name}</h2>
        <div className="mt-4">
          <CompanySummary symbol={company.symbol} name={company.name} />
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-6">
        <p className="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-muted">Recent News</p>
        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-surface-muted" />
            ))}
          </div>
        ) : (
          <NewsFeed items={news} />
        )}
      </section>
    </div>
  );
}

function MarketNewsView() {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`${API_BASE}/api/market-news`)
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((body) => {
        if (!cancelled) setNews(body.items || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-surface p-6">
      <p className="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-muted">Market News</p>
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded bg-surface-muted" />
          ))}
        </div>
      ) : (
        <NewsFeed items={news} />
      )}
    </section>
  );
}

function InfoView({ company, peers }: { company: Stock; peers: Stock[] }) {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-surface p-6">
        <p className="mb-4 text-xs font-medium uppercase tracking-[0.16em] text-muted">Snapshot</p>
        <SnapshotStats symbol={company.symbol} />
      </section>

      <section className="rounded-2xl border border-border bg-surface p-6">
        <p className="mb-4 text-xs font-medium uppercase tracking-[0.16em] text-muted">Price History</p>
        <PriceChart symbol={company.symbol} peers={peers} />
      </section>

      <section className="rounded-2xl border border-border bg-surface p-6">
        <p className="mb-4 text-xs font-medium uppercase tracking-[0.16em] text-muted">Financial Dashboard</p>
        <FinancialDashboard symbol={company.symbol} />
      </section>
    </div>
  );
}
