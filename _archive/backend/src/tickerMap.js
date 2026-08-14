const fs = require("fs");
const path = require("path");
const { secFetch } = require("./secClient");

const CACHE_PATH = path.join(__dirname, "..", "data", "cache", "company_tickers.json");
const REFRESH_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 1 week

let memoryMap = null;

function isFresh(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const age = Date.now() - fs.statSync(filePath).mtimeMs;
  return age < REFRESH_INTERVAL_MS;
}

function buildMap(rawJson) {
  const map = new Map();
  for (const entry of Object.values(rawJson)) {
    map.set(String(entry.ticker).toUpperCase(), {
      cik: String(entry.cik_str).padStart(10, "0"),
      title: entry.title,
    });
  }
  return map;
}

async function loadTickerMap() {
  if (memoryMap) return memoryMap;

  if (isFresh(CACHE_PATH)) {
    const raw = JSON.parse(fs.readFileSync(CACHE_PATH, "utf-8"));
    memoryMap = buildMap(raw);
    return memoryMap;
  }

  const res = await secFetch("https://www.sec.gov/files/company_tickers.json");
  if (!res.ok) {
    if (fs.existsSync(CACHE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CACHE_PATH, "utf-8"));
      memoryMap = buildMap(raw);
      return memoryMap;
    }
    throw new Error(`Failed to fetch SEC ticker directory: ${res.status}`);
  }

  const raw = await res.json();
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(raw));
  memoryMap = buildMap(raw);
  return memoryMap;
}

async function lookupCik(symbol) {
  const map = await loadTickerMap();
  return map.get(symbol.toUpperCase()) || null;
}

module.exports = { loadTickerMap, lookupCik };
