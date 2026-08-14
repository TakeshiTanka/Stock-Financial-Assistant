const fs = require("fs");
const path = require("path");
const { XMLParser } = require("fast-xml-parser");

const CACHE_DIR = path.join(__dirname, "..", "data", "cache", "news");
const CACHE_TTL_MS = 20 * 60 * 1000; // headlines shift fast, but no need to refetch every request

const parser = new XMLParser({ ignoreAttributes: false });

function cachePath(key) {
  return path.join(CACHE_DIR, `${key}.json`);
}

function isCacheFresh(key) {
  const file = cachePath(key);
  if (!fs.existsSync(file)) return false;
  return Date.now() - fs.statSync(file).mtimeMs < CACHE_TTL_MS;
}

/** Strip the " - Source Name" suffix Google News appends to titles. */
function splitTitleAndSource(rawTitle) {
  const idx = rawTitle.lastIndexOf(" - ");
  if (idx === -1) return { title: rawTitle, source: null };
  return { title: rawTitle.slice(0, idx), source: rawTitle.slice(idx + 3) };
}

async function fetchGoogleNews(query) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
  });
  if (!res.ok) return [];

  const xml = await res.text();
  const parsed = parser.parse(xml);
  const items = parsed?.rss?.channel?.item || [];
  const list = Array.isArray(items) ? items : [items];

  return list.slice(0, 12).map((item) => {
    const { title, source } = splitTitleAndSource(String(item.title || ""));
    return {
      title,
      source: source || (typeof item.source === "object" ? item.source["#text"] : item.source) || null,
      link: item.link,
      publishedAt: item.pubDate,
    };
  });
}

async function getCompanyNews(symbol, companyName) {
  const key = `company-${symbol}`;
  if (isCacheFresh(key)) return JSON.parse(fs.readFileSync(cachePath(key), "utf-8"));

  const items = await fetchGoogleNews(`"${companyName}" stock`);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(key), JSON.stringify(items));
  return items;
}

async function getMarketNews() {
  const key = "market";
  if (isCacheFresh(key)) return JSON.parse(fs.readFileSync(cachePath(key), "utf-8"));

  const items = await fetchGoogleNews("stock market");
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(key), JSON.stringify(items));
  return items;
}

module.exports = { getCompanyNews, getMarketNews };
