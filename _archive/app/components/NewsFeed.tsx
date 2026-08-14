type NewsItem = { title: string; source: string | null; link: string; publishedAt: string };

function timeAgo(dateStr: string): string {
  const date = new Date(dateStr).getTime();
  if (Number.isNaN(date)) return "";
  const diffMs = Date.now() - date;
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

export default function NewsFeed({ items }: { items: NewsItem[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted">No recent headlines found.</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.link}>
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-col gap-1 py-4 transition hover:bg-surface-muted"
          >
            <p className="text-sm font-medium leading-snug text-foreground">{item.title}</p>
            <p className="text-xs text-muted">
              {item.source || "News"} · {timeAgo(item.publishedAt)}
            </p>
          </a>
        </li>
      ))}
    </ul>
  );
}
