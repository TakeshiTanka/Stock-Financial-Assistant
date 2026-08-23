/**
 * Thin SEC EDGAR HTTP client.
 *
 * SEC's fair-access policy requires a descriptive User-Agent with contact info
 * and asks for no more than 10 requests/second. Shared framework caching keeps
 * routine page traffic away from this layer; this gate provides bounded
 * protection inside each warm server process.
 */

const MIN_INTERVAL_MS = 250;
const MAX_CONCURRENT_REQUESTS = 2;
const MAX_PENDING_REQUESTS = 24;
const MAX_QUEUE_WAIT_MS = 10_000;

/**
 * Upstream requests must not outlive the host's function budget. Without a
 * ceiling a stalled SEC connection would hold the request open until the
 * platform killed it, turning a slow dependency into a gateway timeout with no
 * diagnostic. Generous enough for the largest companyfacts payloads, which run
 * to tens of megabytes.
 */
const REQUEST_TIMEOUT_MS = 15_000;

let activeRequests = 0;
let pendingRequests = 0;
let lastRequestAt = 0;
let cooldownUntil = 0;
let startGate: Promise<unknown> = Promise.resolve();

export class SecError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SecError";
  }
}

export function buildSecUserAgent(
  contact = process.env.SEC_CONTACT_EMAIL,
  environment = process.env.NODE_ENV,
): string {
  const identity = contact?.trim();
  if (!identity && environment === "production") {
    throw new SecError("SEC_CONTACT_EMAIL is required in production", 500);
  }
  return `CompanyResearchPlatform/1.0 (${identity || "development@example.com"})`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireSlot(enqueuedAt: number): Promise<void> {
  while (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    if (Date.now() - enqueuedAt >= MAX_QUEUE_WAIT_MS) {
      throw new SecError("SEC request queue wait exceeded", 503);
    }
    await sleep(25);
  }
  activeRequests += 1;
}

async function reserveStart(enqueuedAt: number): Promise<void> {
  const reservation = startGate.then(async () => {
    if (Date.now() - enqueuedAt >= MAX_QUEUE_WAIT_MS) {
      throw new SecError("SEC request queue wait exceeded", 503);
    }
    const earliest = Math.max(lastRequestAt + MIN_INTERVAL_MS, cooldownUntil);
    const wait = earliest - Date.now();
    if (wait > 0) await sleep(wait);
    if (Date.now() - enqueuedAt >= MAX_QUEUE_WAIT_MS) {
      throw new SecError("SEC request queue wait exceeded", 503);
    }
    lastRequestAt = Date.now();
  });
  startGate = reservation.catch(() => undefined);
  await reservation;
}

async function schedule<T>(task: () => Promise<T>): Promise<T> {
  if (pendingRequests >= MAX_PENDING_REQUESTS) {
    throw new SecError("SEC request queue is full", 503);
  }

  pendingRequests += 1;
  const enqueuedAt = Date.now();
  let acquired = false;
  try {
    await acquireSlot(enqueuedAt);
    acquired = true;
    await reserveStart(enqueuedAt);
    return await task();
  } finally {
    pendingRequests -= 1;
    if (acquired) activeRequests -= 1;
  }
}

function applyRateLimitCooldown(response: Response): void {
  const retryAfter = response.headers.get("retry-after");
  const seconds = retryAfter ? Number(retryAfter) : Number.NaN;
  const parsedDate = retryAfter ? Date.parse(retryAfter) : Number.NaN;
  const requestedDelay = Number.isFinite(seconds)
    ? seconds * 1_000
    : Number.isFinite(parsedDate)
      ? parsedDate - Date.now()
      : response.status === 403
        ? 30_000
        : 5_000;
  const delay = Math.min(60_000, Math.max(1_000, requestedDelay));
  cooldownUntil = Math.max(cooldownUntil, Date.now() + delay);
}

async function fetchSecJsonOnce<T>(url: string): Promise<T | null> {
  return schedule(async () => {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": buildSecUserAgent(), Accept: "application/json" },
        // We do our own disk caching; don't let fetch layer another one on top.
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const name = (err as Error).name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new SecError(`SEC request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`, 504);
      }
      throw new SecError("Network error reaching SEC", 502);
    }

    // SEC returns 403 when its fair-access policy is breached. Surfacing it
    // distinctly matters in production, where many instances share one egress
    // address and can collectively exceed the limit.
    if (res.status === 403 || res.status === 429) {
      applyRateLimitCooldown(res);
      throw new SecError("SEC rate limit reached", res.status);
    }

    // A company that has never filed the requested resource is a legitimate
    // "no data" answer, not an error worth surfacing to the user.
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new SecError(`SEC returned ${res.status}`, res.status);
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new SecError("SEC returned malformed JSON", 502);
    }
  });
}

export async function secFetchJson<T>(url: string): Promise<T | null> {
  try {
    return await fetchSecJsonOnce<T>(url);
  } catch (error) {
    // A truncated/malformed response or a transient network failure is safe to
    // retry once. The second attempt passes through the same concurrency and
    // rate-limit gate; timeouts and provider throttling are never extended.
    if (!(error instanceof SecError) || error.status !== 502) throw error;
    return fetchSecJsonOnce<T>(url);
  }
}
