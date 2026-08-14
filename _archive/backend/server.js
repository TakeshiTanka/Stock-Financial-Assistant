const express = require("express");
const cors = require("cors");
const { getFinancials } = require("./src/financialsService");
const { getPriceHistory } = require("./src/priceService");
const { getCompanyNews, getMarketNews } = require("./src/newsService");
const { getCompanyProfile } = require("./src/companyProfileService");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/stocks/:symbol/financials", async (req, res) => {
  const { symbol } = req.params;
  if (!/^[A-Za-z.]{1,10}$/.test(symbol)) {
    return res.status(400).json({ error: "invalid_symbol", message: "Malformed ticker symbol." });
  }

  try {
    const result = await getFinancials(symbol);
    if (result.error === "not_found") return res.status(404).json(result);
    if (result.error === "no_data") return res.status(404).json(result);
    res.json(result);
  } catch (err) {
    console.error(`Failed to load financials for ${symbol}:`, err);
    res.status(502).json({ error: "sec_fetch_failed", message: "Could not reach SEC EDGAR." });
  }
});

app.get("/api/stocks/:symbol/price", async (req, res) => {
  const { symbol } = req.params;
  if (!/^[A-Za-z.]{1,10}$/.test(symbol)) {
    return res.status(400).json({ error: "invalid_symbol", message: "Malformed ticker symbol." });
  }

  try {
    const result = await getPriceHistory(symbol);
    if (result.error === "no_data") return res.status(404).json(result);
    res.json(result);
  } catch (err) {
    console.error(`Failed to load price history for ${symbol}:`, err);
    res.status(502).json({ error: "price_fetch_failed", message: "Could not reach the price data source." });
  }
});

app.get("/api/stocks/:symbol/news", async (req, res) => {
  const { symbol } = req.params;
  const { name } = req.query;
  if (!/^[A-Za-z.]{1,10}$/.test(symbol)) {
    return res.status(400).json({ error: "invalid_symbol", message: "Malformed ticker symbol." });
  }
  if (!name) {
    return res.status(400).json({ error: "missing_name", message: "A company name is required." });
  }

  try {
    const items = await getCompanyNews(symbol, String(name));
    res.json({ symbol: symbol.toUpperCase(), items });
  } catch (err) {
    console.error(`Failed to load news for ${symbol}:`, err);
    res.status(502).json({ error: "news_fetch_failed", message: "Could not reach the news source." });
  }
});

app.get("/api/stocks/:symbol/profile", async (req, res) => {
  const { symbol } = req.params;
  const { name } = req.query;
  if (!/^[A-Za-z.]{1,10}$/.test(symbol)) {
    return res.status(400).json({ error: "invalid_symbol", message: "Malformed ticker symbol." });
  }
  if (!name) {
    return res.status(400).json({ error: "missing_name", message: "A company name is required." });
  }

  try {
    const profile = await getCompanyProfile(symbol, String(name));
    res.json(profile);
  } catch (err) {
    console.error(`Failed to load profile for ${symbol}:`, err);
    res.status(502).json({ error: "profile_fetch_failed", message: "Could not reach the profile source." });
  }
});

app.get("/api/market-news", async (_req, res) => {
  try {
    const items = await getMarketNews();
    res.json({ items });
  } catch (err) {
    console.error("Failed to load market news:", err);
    res.status(502).json({ error: "news_fetch_failed", message: "Could not reach the news source." });
  }
});

app.listen(PORT, () => {
  console.log(`Intrinsic backend listening on http://localhost:${PORT}`);
});
