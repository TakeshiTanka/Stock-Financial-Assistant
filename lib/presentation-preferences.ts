import {
  defaultPresentationConfig,
  migratePresentationConfig,
  type PresentationConfig,
} from "@/lib/presentation-config";

const PREFIX = "equity-research:presentation-config:v1";
const CHANGE_EVENT = "presentation-config-change";

export interface PresentationStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PresentationPreferenceSnapshot {
  global: PresentationConfig;
  companyOverride: PresentationConfig | null;
  effective: PresentationConfig;
}

const cache = new Map<string, { raw: string; snapshot: PresentationPreferenceSnapshot }>();
const serverSnapshots = new Map<string, PresentationPreferenceSnapshot>();

export const presentationPreferenceKeys = (ticker: string) => ({
  global: `${PREFIX}:global`,
  company: `${PREFIX}:company:${ticker.toUpperCase()}`,
});

function parse(raw: string | null, ticker: string): PresentationConfig | null {
  if (raw === null) return null;
  try {
    return migratePresentationConfig(JSON.parse(raw), ticker);
  } catch {
    return null;
  }
}

export function readPresentationPreferences(
  storage: PresentationStorageLike,
  ticker: string,
): PresentationPreferenceSnapshot {
  const symbol = ticker.toUpperCase();
  const keys = presentationPreferenceKeys(symbol);
  const global = parse(storage.getItem(keys.global), symbol) ?? defaultPresentationConfig(symbol);
  const companyOverride = parse(storage.getItem(keys.company), symbol);
  return { global, companyOverride, effective: companyOverride ?? global };
}

export function writePresentationPreference(
  storage: PresentationStorageLike,
  ticker: string,
  scope: "global" | "company",
  config: PresentationConfig,
): void {
  const symbol = ticker.toUpperCase();
  const keys = presentationPreferenceKeys(symbol);
  storage.setItem(
    scope === "global" ? keys.global : keys.company,
    JSON.stringify(migratePresentationConfig(config, symbol)),
  );
}

export function resetPresentationPreference(
  storage: PresentationStorageLike,
  ticker: string,
  scope: "global" | "company",
): void {
  const symbol = ticker.toUpperCase();
  const keys = presentationPreferenceKeys(symbol);
  if (scope === "global") storage.setItem(keys.global, JSON.stringify(defaultPresentationConfig(symbol)));
  else storage.removeItem(keys.company);
}

function browserStorage(): PresentationStorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getPresentationPreferenceSnapshot(ticker: string): PresentationPreferenceSnapshot {
  const storage = browserStorage();
  if (!storage) return getPresentationServerSnapshot(ticker);
  const symbol = ticker.toUpperCase();
  const keys = presentationPreferenceKeys(symbol);
  const globalRaw = storage.getItem(keys.global);
  const companyRaw = storage.getItem(keys.company);
  const raw = `${globalRaw ?? ""}\u0000${companyRaw ?? ""}`;
  const cached = cache.get(symbol);
  if (cached?.raw === raw) return cached.snapshot;
  const snapshot = readPresentationPreferences(storage, symbol);
  cache.set(symbol, { raw, snapshot });
  return snapshot;
}

export function getPresentationServerSnapshot(ticker: string): PresentationPreferenceSnapshot {
  const symbol = ticker.toUpperCase();
  let snapshot = serverSnapshots.get(symbol);
  if (!snapshot) {
    const config = defaultPresentationConfig(symbol);
    snapshot = { global: config, companyOverride: null, effective: config };
    serverSnapshots.set(symbol, snapshot);
  }
  return snapshot;
}

export function subscribeToPresentationPreferences(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function savePresentationPreference(
  ticker: string,
  scope: "global" | "company",
  config: PresentationConfig,
): void {
  const storage = browserStorage();
  if (!storage) return;
  writePresentationPreference(storage, ticker, scope, config);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function clearPresentationPreference(ticker: string, scope: "global" | "company"): void {
  const storage = browserStorage();
  if (!storage) return;
  resetPresentationPreference(storage, ticker, scope);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}
