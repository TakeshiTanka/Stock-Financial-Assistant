import {
  defaultTearSheetConfig,
  migrateTearSheetConfig,
  type TearSheetConfig,
} from "@/lib/tear-sheet-config";

const PREFIX = "equity-research:tear-sheet-config:v1";
const CHANGE_EVENT = "tear-sheet-config-change";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TearSheetPreferenceSnapshot {
  global: TearSheetConfig;
  companyOverride: TearSheetConfig | null;
  effective: TearSheetConfig;
}

const cache = new Map<string, { raw: string; snapshot: TearSheetPreferenceSnapshot }>();
const serverSnapshots = new Map<string, TearSheetPreferenceSnapshot>();

export const tearSheetPreferenceKeys = (ticker: string) => ({
  global: `${PREFIX}:global`,
  company: `${PREFIX}:company:${ticker.toUpperCase()}`,
});

function parse(raw: string | null): TearSheetConfig | null {
  if (raw === null) return null;
  try {
    return migrateTearSheetConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function readTearSheetPreferences(storage: StorageLike, ticker: string): TearSheetPreferenceSnapshot {
  const keys = tearSheetPreferenceKeys(ticker);
  const global = parse(storage.getItem(keys.global)) ?? defaultTearSheetConfig();
  const companyOverride = parse(storage.getItem(keys.company));
  return { global, companyOverride, effective: companyOverride ?? global };
}

export function writeTearSheetPreference(
  storage: StorageLike,
  ticker: string,
  scope: "global" | "company",
  config: TearSheetConfig,
): void {
  const keys = tearSheetPreferenceKeys(ticker);
  storage.setItem(scope === "global" ? keys.global : keys.company, JSON.stringify(migrateTearSheetConfig(config)));
}

export function resetTearSheetPreference(
  storage: StorageLike,
  ticker: string,
  scope: "global" | "company",
): void {
  const keys = tearSheetPreferenceKeys(ticker);
  if (scope === "global") storage.setItem(keys.global, JSON.stringify(defaultTearSheetConfig()));
  else storage.removeItem(keys.company);
}

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getTearSheetPreferenceSnapshot(ticker: string): TearSheetPreferenceSnapshot {
  const storage = browserStorage();
  if (!storage) return getTearSheetServerSnapshot(ticker);
  const keys = tearSheetPreferenceKeys(ticker);
  const globalRaw = storage.getItem(keys.global);
  const companyRaw = storage.getItem(keys.company);
  const raw = `${globalRaw ?? ""}\u0000${companyRaw ?? ""}`;
  const symbol = ticker.toUpperCase();
  const cached = cache.get(symbol);
  if (cached?.raw === raw) return cached.snapshot;
  const snapshot = readTearSheetPreferences(storage, symbol);
  cache.set(symbol, { raw, snapshot });
  return snapshot;
}

export function getTearSheetServerSnapshot(ticker: string): TearSheetPreferenceSnapshot {
  const symbol = ticker.toUpperCase();
  let snapshot = serverSnapshots.get(symbol);
  if (!snapshot) {
    const config = defaultTearSheetConfig();
    snapshot = { global: config, companyOverride: null, effective: config };
    serverSnapshots.set(symbol, snapshot);
  }
  return snapshot;
}

export function subscribeToTearSheetPreferences(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function saveTearSheetPreference(
  ticker: string,
  scope: "global" | "company",
  config: TearSheetConfig,
): void {
  const storage = browserStorage();
  if (!storage) return;
  writeTearSheetPreference(storage, ticker, scope, config);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function clearTearSheetPreference(ticker: string, scope: "global" | "company"): void {
  const storage = browserStorage();
  if (!storage) return;
  resetTearSheetPreference(storage, ticker, scope);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}
