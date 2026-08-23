import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Disk cache for upstream responses.
 *
 * Deliberately file-based rather than a database: this is a single-user tool and
 * everything here is re-fetchable from SEC EDGAR, so a cache miss costs a
 * request rather than correctness.
 *
 * On a serverless host the project directory is read-only and only the system
 * temp directory is writable, so the cache root follows the environment. There
 * the cache is per-instance and evaporates when the instance recycles, which is
 * fine — it still absorbs repeat requests on a warm instance, and the route-level
 * revalidation in the pages is what actually protects SEC from public traffic.
 */
const serverless = Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
const CACHE_DIR = process.env.RESEARCH_CACHE_DIR?.trim()
  ? path.resolve(process.env.RESEARCH_CACHE_DIR)
  : serverless
    ? path.join(os.tmpdir(), "company-research-cache")
    : path.join(process.cwd(), ".cache");

/**
 * Bump whenever the shape or meaning of cached data changes — a new line item,
 * a different period-labeling rule, a fix to how a figure is selected.
 *
 * Entries are stored under a directory named for this version, so raising it
 * makes every prior entry unreachable and forces a refetch. Without it, changing
 * the normalizer leaves yesterday's differently-shaped JSON in place and the app
 * quietly serves stale results that no longer match the code.
 */
export const CACHE_VERSION = "v5";

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true });
}

function cachePath(namespace: string, key: string) {
  const safe = key.replace(/[^A-Za-z0-9._-]/g, "_");
  return path.join(CACHE_DIR, CACHE_VERSION, namespace, `${safe}.json`);
}

export async function readCache<T>(
  namespace: string,
  key: string,
  maxAgeMs: number,
): Promise<T | null> {
  const file = cachePath(namespace, key);
  try {
    const stat = await fs.stat(file);
    if (Date.now() - stat.mtimeMs > maxAgeMs) return null;
    return JSON.parse(await fs.readFile(file, "utf-8")) as T;
  } catch {
    return null;
  }
}

/** Read an expired entry within a bounded stale-if-error window. */
export async function readCacheStale<T>(
  namespace: string,
  key: string,
  maxAgeMs: number,
): Promise<T | null> {
  try {
    const file = cachePath(namespace, key);
    const stat = await fs.stat(file);
    if (Date.now() - stat.mtimeMs > maxAgeMs) return null;
    return JSON.parse(await fs.readFile(file, "utf-8")) as T;
  } catch {
    return null;
  }
}

/**
 * Persist a cache entry, never failing the caller.
 *
 * A cache is an optimization; a request must not fail because one could not be
 * written. Two real failures made that concrete: a read-only filesystem on a
 * serverless host, and two concurrent requests for the same ticker racing on an
 * identical temp filename, where one rename succeeded and the other hit ENOENT
 * or EPERM. The temp name is now unique per write, and any error is swallowed
 * after being surfaced in development.
 */
export async function writeCache(namespace: string, key: string, value: unknown): Promise<void> {
  const file = cachePath(namespace, key);
  // A unique suffix per call — the process id alone collided between concurrent
  // writes for the same key inside one process.
  const tmp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;

  try {
    await ensureDir(path.dirname(file));
    // Write then rename, so a crash mid-write cannot leave truncated JSON that
    // poisons every later read.
    await fs.writeFile(tmp, JSON.stringify(value), "utf-8");
    await fs.rename(tmp, file);
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[cache] could not persist ${namespace}/${key}:`, (error as Error).message);
    }
    // Best effort cleanup; ignore if the temp file is already gone.
    await fs.rm(tmp, { force: true }).catch(() => undefined);
  }
}

const ONE_HOUR = 60 * 60 * 1000;
export const ONE_DAY = 24 * ONE_HOUR;
export const ONE_WEEK = 7 * ONE_DAY;
export const THIRTY_DAYS = 30 * ONE_DAY;
