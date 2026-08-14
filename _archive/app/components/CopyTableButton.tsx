"use client";

import { useState } from "react";

export default function CopyTableButton({ rows }: { rows: (string | number)[][] }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const tsv = rows.map((row) => row.join("\t")).join("\n");
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard permission denied — silently ignore, nothing else we can do
    }
  }

  return (
    <button
      onClick={handleCopy}
      className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted transition hover:border-foreground/30 hover:text-foreground"
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
        <rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.7" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" strokeWidth="1.7" />
      </svg>
      {copied ? "Copied!" : "Copy table"}
    </button>
  );
}
