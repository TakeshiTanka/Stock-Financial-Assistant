"use client";

import Logo from "@/app/components/Logo";

export type Tab = "home" | "news" | "info";

const ICONS: Record<Tab, React.ReactNode> = {
  home: (
    <path
      d="M3 10.5 12 3l9 7.5M5 9v10a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  news: (
    <path
      d="M5 4h11a1 1 0 0 1 1 1v13.5a1.5 1.5 0 0 0 1.5 1.5H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1Z M8 8h6M8 11.5h6M8 15h3.5"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
  info: (
    <path
      d="M4 19V10.5M10 19V5M16 19v-8M4 19h16"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ),
};

const LABELS: Record<Tab, string> = { home: "Home", news: "News", info: "Info" };

export default function Sidebar({
  activeTab,
  onChange,
  onLogoClick,
}: {
  activeTab: Tab;
  onChange: (tab: Tab) => void;
  onLogoClick: () => void;
}) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-border px-4 py-6">
      <button onClick={onLogoClick} className="mb-10 px-2 text-left">
        <Logo />
      </button>

      <nav className="flex flex-col gap-1">
        {(["home", "news", "info"] as Tab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => onChange(tab)}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              activeTab === tab
                ? "bg-positive text-background"
                : "text-muted hover:bg-surface hover:text-foreground"
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24">
              {ICONS[tab]}
            </svg>
            {LABELS[tab]}
          </button>
        ))}
      </nav>
    </aside>
  );
}
