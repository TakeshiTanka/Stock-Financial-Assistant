"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { peerColor } from "@/app/components/ComparePicker";

type PricePoint = { date: string; close: number };
type PriceResponse = {
  symbol: string;
  currency: string;
  price: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  history: PricePoint[];
};
type Peer = { symbol: string; name: string };

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const percent1 = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" });

const W = 800;
const H = 280;
const PAD = 8;

function normalize(history: PricePoint[]) {
  const first = history[0]?.close;
  if (!first) return [];
  return history.map((h) => ({ date: h.date, value: (h.close / first - 1) * 100 }));
}

export default function PriceChart({ symbol, peers = [] }: { symbol: string; peers?: Peer[] }) {
  const [primary, setPrimary] = useState<PriceResponse | null>(null);
  const [peerData, setPeerData] = useState<Record<string, PriceResponse>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const isComparing = peers.length > 0;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPrimary(null);
    setPeerData({});

    const fetchOne = (sym: string) =>
      fetch(`${API_BASE}/api/stocks/${sym}/price`).then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw body;
        return body as PriceResponse;
      });

    Promise.all([fetchOne(symbol), ...peers.map((p) => fetchOne(p.symbol))])
      .then(([primaryBody, ...peerBodies]) => {
        if (cancelled) return;
        setPrimary(primaryBody);
        const map: Record<string, PriceResponse> = {};
        peerBodies.forEach((b) => (map[b.symbol] = b));
        setPeerData(map);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || "Could not load price history.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, peers.map((p) => p.symbol).join(",")]);

  const series = useMemo(() => {
    if (!primary) return [];
    const all = [
      { symbol: primary.symbol, color: "var(--accent)", points: isComparing ? normalize(primary.history) : primary.history.map((h) => ({ date: h.date, value: h.close })) },
      ...peers
        .map((p, i) => peerData[p.symbol] && { symbol: p.symbol, color: peerColor(i), points: normalize(peerData[p.symbol].history) })
        .filter((s): s is { symbol: string; color: string; points: { date: string; value: number }[] } => Boolean(s)),
    ];
    return all.filter((s) => s.points.length > 0);
  }, [primary, peerData, peers, isComparing]);

  const { min, max, geometry } = useMemo(() => {
    if (series.length === 0) return { min: 0, max: 0, geometry: [] as { symbol: string; color: string; d: string; points: { x: number; y: number; date: string; value: number }[] }[] };
    const values = series.flatMap((s) => s.points.map((p) => p.value));
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const geometry = series.map((s) => {
      const points = s.points.map((p, i) => ({
        x: (i / (s.points.length - 1)) * (W - PAD * 2) + PAD,
        y: H - PAD - ((p.value - min) / span) * (H - PAD * 2),
        date: p.date,
        value: p.value,
      }));
      const d = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
      return { symbol: s.symbol, color: s.color, d, points };
    });
    return { min, max, geometry };
  }, [series]);

  function handleMove(e: React.MouseEvent<SVGSVGElement>) {
    if (!svgRef.current || geometry.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const primaryPoints = geometry[0].points;
    let nearest = 0;
    let nearestDist = Infinity;
    primaryPoints.forEach((p, i) => {
      const d = Math.abs(p.x - relX);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = i;
      }
    });
    setHoverIndex(nearest);
  }

  if (loading) return <div className="h-72 animate-pulse rounded-xl bg-surface-muted" />;
  if (error) {
    return <div className="rounded-xl border border-border bg-surface px-6 py-8 text-sm text-muted">{error}</div>;
  }
  if (!primary || geometry.length === 0) return null;

  const first = primary.history[0];
  const last = primary.history[primary.history.length - 1];
  const change = (last.close - first.close) / first.close;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <span className="text-3xl font-semibold text-foreground">{usd.format(primary.price)}</span>
          <span className={change >= 0 ? "text-sm font-medium text-positive" : "text-sm font-medium text-negative"}>
            {percent1.format(change)} over 5 years
          </span>
        </div>

        {isComparing && (
          <ul className="flex flex-wrap gap-3">
            {geometry.map((s) => (
              <li key={s.symbol} className="flex items-center gap-1.5 text-xs font-medium text-muted">
                <span className="inline-block h-0.5 w-4" style={{ backgroundColor: s.color }} />
                {s.symbol}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full cursor-crosshair"
          onMouseMove={handleMove}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="var(--border)" strokeWidth={1} />
          ))}
          {isComparing && min < 0 && max > 0 && (
            <line
              x1={0}
              x2={W}
              y1={H - PAD - ((0 - min) / (max - min || 1)) * (H - PAD * 2)}
              y2={H - PAD - ((0 - min) / (max - min || 1)) * (H - PAD * 2)}
              stroke="var(--muted)"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
          )}
          {geometry.map((s) => (
            <path key={s.symbol} d={s.d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hoverIndex != null &&
            geometry.map((s) => {
              const p = s.points[hoverIndex];
              if (!p) return null;
              return (
                <g key={s.symbol}>
                  <line x1={p.x} x2={p.x} y1={0} y2={H} stroke="var(--foreground)" strokeOpacity={0.15} strokeWidth={1} />
                  <circle cx={p.x} cy={p.y} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
                </g>
              );
            })}
        </svg>

        {hoverIndex != null && geometry[0].points[hoverIndex] && (
          <div
            className="pointer-events-none absolute z-10 w-max -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg shadow-black/30"
            style={{ left: `${(geometry[0].points[hoverIndex].x / W) * 100}%`, top: 0 }}
          >
            <p className="mb-1 text-muted">{geometry[0].points[hoverIndex].date}</p>
            {geometry.map((s) => {
              const p = s.points[hoverIndex];
              if (!p) return null;
              return (
                <p key={s.symbol} className="flex items-center gap-1.5 font-semibold text-foreground">
                  <span className="inline-block h-0.5 w-3" style={{ backgroundColor: s.color }} />
                  {s.symbol}: {isComparing ? percent1.format(p.value / 100) : usd.format(p.value)}
                </p>
              );
            })}
          </div>
        )}

        <div className="mt-2 flex justify-between text-xs text-muted">
          <span>{first.date}</span>
          <span>{last.date}</span>
        </div>
      </div>
    </div>
  );
}
