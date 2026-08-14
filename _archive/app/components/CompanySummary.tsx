"use client";

import { useEffect, useState } from "react";

type Profile = { symbol: string; summary: string | null; source: string | null };

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function CompanySummary({ symbol, name }: { symbol: string; name: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setProfile(null);

    fetch(`${API_BASE}/api/stocks/${symbol}/profile?name=${encodeURIComponent(name)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!cancelled) setProfile(body);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol, name]);

  if (loading) {
    return (
      <div className="space-y-2">
        <div className="h-4 w-full animate-pulse rounded bg-surface-muted" />
        <div className="h-4 w-full animate-pulse rounded bg-surface-muted" />
        <div className="h-4 w-2/3 animate-pulse rounded bg-surface-muted" />
      </div>
    );
  }

  if (!profile?.summary) {
    return <p className="text-sm text-muted">No business summary available for {name}.</p>;
  }

  return (
    <div>
      <p className="text-sm leading-6 text-body">{profile.summary}</p>
      {profile.source && <p className="mt-2 text-xs text-muted">Source: {profile.source}</p>}
    </div>
  );
}
