const fs = require("fs");
const path = require("path");

const CACHE_DIR = path.join(__dirname, "..", "data", "cache", "profiles");
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // business summaries barely change — cache a month

const USER_AGENT = "Intrinsic Stock Research (takeshi.tanaka@outlook.com)";

function cachePath(symbol) {
  return path.join(CACHE_DIR, `${symbol}.json`);
}

function isCacheFresh(symbol) {
  const file = cachePath(symbol);
  if (!fs.existsSync(file)) return false;
  return Date.now() - fs.statSync(file).mtimeMs < CACHE_TTL_MS;
}

async function resolveWikipediaTitle(companyName) {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    companyName
  )}&format=json&srlimit=1`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) return null;
  const json = await res.json();
  const hit = json?.query?.search?.[0];
  return hit ? hit.title : null;
}

async function fetchWikipediaSummary(title) {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) return null;
  const json = await res.json();
  return json.extract || null;
}

async function getCompanyProfile(symbol, companyName) {
  const upperSymbol = symbol.toUpperCase();

  if (isCacheFresh(upperSymbol)) {
    return JSON.parse(fs.readFileSync(cachePath(upperSymbol), "utf-8"));
  }

  const title = await resolveWikipediaTitle(companyName);
  const summary = title ? await fetchWikipediaSummary(title) : null;

  const profile = {
    symbol: upperSymbol,
    summary: summary || null,
    source: summary ? "Wikipedia" : null,
  };

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(upperSymbol), JSON.stringify(profile));
  return profile;
}

module.exports = { getCompanyProfile };
