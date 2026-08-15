/**
 * Thin SEC EDGAR HTTP client.
 *
 * SEC's fair-access policy requires a descriptive User-Agent with contact info
 * and asks for no more than 10 requests/second. We serialize requests through a
 * single promise chain so concurrent callers can't collectively exceed that.
 */

const CONTACT = process.env.SEC_CONTACT_EMAIL || "research-platform@example.com";
const USER_AGENT = `CompanyResearchPlatform/1.0 (${CONTACT})`;
const MIN_INTERVAL_MS = 110;

/**
 * Upstream requests must not outlive the host's function budget. Without a
 * ceiling a stalled SEC connection would hold the request open until the
 * platform killed it, turning a slow dependency into a gateway timeout with no
 * diagnostic. Generous enough for the largest companyfacts payloads, which run
 * to tens of megabytes.
 */
const REQUEST_TIMEOUT_MS = 15_000;

let queue: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Serialize and throttle every SEC request, regardless of caller concurrency. */
function schedule<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    return task();
  });
  // Keep the chain alive even if this task rejects.
  queue = run.catch(() => undefined);
  return run;
}

export class SecError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SecError";
  }
}

export async function secFetchJson<T>(url: string): Promise<T | null> {
  return schedule(async () => {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        // We do our own disk caching; don't let fetch layer another one on top.
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const error = err as Error;
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new SecError(`SEC request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`, 504);
      }
      throw new SecError(`Network error reaching SEC: ${error.message}`, 0);
    }

    // SEC returns 403 when its fair-access policy is breached. Surfacing it
    // distinctly matters in production, where many instances share one egress
    // address and can collectively exceed the limit.
    if (res.status === 403 || res.status === 429) {
      throw new SecError(
        "SEC rate limit reached. The platform throttles requests, but shared egress can still trip the limit.",
        res.status,
      );
    }

    // A company that has never filed the requested resource is a legitimate
    // "no data" answer, not an error worth surfacing to the user.
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new SecError(`SEC returned ${res.status} for ${url}`, res.status);
    }
    return (await res.json()) as T;
  });
}
