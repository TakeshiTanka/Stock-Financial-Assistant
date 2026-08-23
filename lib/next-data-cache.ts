/**
 * Next's durable cache is available inside the application runtime but not in
 * standalone tsx verification scripts. Keep those scripts on the canonical
 * loaders and fall back only for that specific missing-runtime invariant.
 */
export async function withNextDataCache<T>(cached: () => Promise<T>, direct: () => Promise<T>): Promise<T> {
  try {
    return await cached();
  } catch (error) {
    if (error instanceof Error && error.message.includes("incrementalCache missing")) {
      return direct();
    }
    throw error;
  }
}
