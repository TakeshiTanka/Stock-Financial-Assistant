import {
  compsStorageKey,
  defaultCompsConfig,
  migrateCompsConfig,
  type CompsConfig,
} from "@/lib/comps/config";

const CHANGE_EVENT = "comps-config-change";

export interface CompsStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const cache = new Map<string, { raw: string | null; config: CompsConfig }>();
const serverSnapshots = new Map<string, CompsConfig>();

export function readCompsPreference(storage: CompsStorageLike, ticker: string): CompsConfig {
  const raw = storage.getItem(compsStorageKey(ticker));
  if (raw === null) return defaultCompsConfig();
  try {
    return migrateCompsConfig(JSON.parse(raw), ticker);
  } catch {
    return defaultCompsConfig();
  }
}

export function writeCompsPreference(
  storage: CompsStorageLike,
  ticker: string,
  config: CompsConfig,
): void {
  storage.setItem(compsStorageKey(ticker), JSON.stringify(migrateCompsConfig(config, ticker)));
}

export function resetCompsPreference(storage: CompsStorageLike, ticker: string): void {
  storage.removeItem(compsStorageKey(ticker));
}

function browserStorage(): CompsStorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getCompsPreferenceSnapshot(ticker: string): CompsConfig {
  const storage = browserStorage();
  if (!storage) return getCompsServerSnapshot(ticker);
  const symbol = ticker.toUpperCase();
  const raw = storage.getItem(compsStorageKey(symbol));
  const cached = cache.get(symbol);
  if (cached?.raw === raw) return cached.config;
  const config = readCompsPreference(storage, symbol);
  cache.set(symbol, { raw, config });
  return config;
}

export function getCompsServerSnapshot(ticker: string): CompsConfig {
  const symbol = ticker.toUpperCase();
  let config = serverSnapshots.get(symbol);
  if (!config) {
    config = defaultCompsConfig();
    serverSnapshots.set(symbol, config);
  }
  return config;
}

export function subscribeToCompsPreferences(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function saveCompsPreference(ticker: string, config: CompsConfig): void {
  const storage = browserStorage();
  if (!storage) return;
  writeCompsPreference(storage, ticker, config);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function clearCompsPreference(ticker: string): void {
  const storage = browserStorage();
  if (!storage) return;
  resetCompsPreference(storage, ticker);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}
