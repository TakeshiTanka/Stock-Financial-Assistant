const fs = require("fs");
const path = require("path");

const CACHE_DIR = path.join(__dirname, "..", "data", "cache", "prices");
const CACHE_TTL_MS = 15 * 60 * 1000; // price data is live — keep the cache short

function cachePath(symbol) {
  return path.join(CACHE_DIR, `${symbol}.json`);
}

function isCacheFresh(symbol) {
  const file = cachePath(symbol);
  if (!fs.existsSync(file)) return false;
  return Date.now() - fs.statSync(file).mtimeMs < CACHE_TTL_MS;
}

async function fetchFromYahoo(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1wk`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      Accept: "application/json",
    },
  });
  if (!res.ok) return null;

  const json = await res.json();
  const result = json.chart && json.chart.result && json.chart.result[0];
  if (!result) return null;

  const { meta, timestamp, indicators } = result;
  const closes = indicators.quote[0].close;

  const history = [];
  for (let i = 0; i < timestamp.length; i++) {
    if (closes[i] == null) continue;
    history.push({
      date: new Date(timestamp[i] * 1000).toISOString().slice(0, 10),
      close: closes[i],
    });
  }

  return {
    symbol: meta.symbol,
    currency: meta.currency,
    price: meta.regularMarketPrice,
    fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
    history,
  };
}

async function getPriceHistory(symbol) {
  const upperSymbol = symbol.toUpperCase();

  if (isCacheFresh(upperSymbol)) {
    return JSON.parse(fs.readFileSync(cachePath(upperSymbol), "utf-8"));
  }

  const data = await fetchFromYahoo(upperSymbol);
  if (!data || !data.history.length) {
    return { error: "no_data", message: `No price history was found for ${upperSymbol}.` };
  }

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(upperSymbol), JSON.stringify(data));

  return data;
}

module.exports = { getPriceHistory };
