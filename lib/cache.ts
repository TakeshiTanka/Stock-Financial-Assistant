import fs from "node:fs/promises";
import path from "node:path";

/**
 * Disk cache under .cache/. Deliberately file-based rather than a database:
 * this is a single-user tool, and requiring Postgres would mean a server to
 * install and keep running for data that is at most a few MB per company.
 * Everything here is derived from SEC filings and can be re-fetched at will.
 */
const CACHE_DIR = path.join(process.cwd(), ".cache");

/**
 * Bump whenever the shape or meaning of cached data changes — a new line item,
 * a different period-labeling rule, a fix to how a figure is selected.
 *
 * Entries are stored under a directory named for this version, so raising it
 * makes every prior entry unreachable and forces a refetch. Without it, changing
 * the normalizer leaves yesterday's differently-shaped JSON in place and the app
 * quietly serves stale results that no longer match the code.
 */
export const CACHE_VERSION = "v2";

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

/** Read a cache entry regardless of age — used as a fallback when the network fails. */
export async function readCacheStale<T>(namespace: string, key: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(cachePath(namespace, key), "utf-8")) as T;
  } catch {
    return null;
  }
}

export async function writeCache(namespace: string, key: string, value: unknown): Promise<void> {
  const file = cachePath(namespace, key);
  await ensureDir(path.dirname(file));
  // Write to a temp file then rename, so a crash mid-write can't leave a
  // truncated JSON file that poisons every later read.
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value), "utf-8");
  await fs.rename(tmp, file);
}

export const ONE_HOUR = 60 * 60 * 1000;
export const ONE_DAY = 24 * ONE_HOUR;
export const ONE_WEEK = 7 * ONE_DAY;
