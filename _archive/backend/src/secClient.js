const SEC_CONTACT_EMAIL = process.env.SEC_CONTACT_EMAIL || "takeshi.tanaka@outlook.com";
const USER_AGENT = `Intrinsic Stock Research (${SEC_CONTACT_EMAIL})`;

let lastRequestAt = 0;
const MIN_INTERVAL_MS = 120; // stay well under SEC's 10 req/sec fair-access limit

async function throttle() {
  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

async function secFetch(url) {
  await throttle();
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
  });
  return res;
}

module.exports = { secFetch };
