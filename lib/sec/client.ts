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
      });
    } catch (err) {
      throw new SecError(`Network error reaching SEC: ${(err as Error).message}`, 0);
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
