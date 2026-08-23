/**
 * Deduplicate concurrent work for the same key inside one server process.
 *
 * Shared framework caching protects across requests and instances. This small
 * guard covers the remaining race inside a warm process while a cache entry is
 * being populated.
 */
export class SingleFlight {
  private readonly requests = new Map<string, Promise<unknown>>();

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.requests.get(key);
    if (existing) return existing as Promise<T>;

    const request = Promise.resolve().then(task);
    this.requests.set(key, request);

    void request
      .finally(() => {
        if (this.requests.get(key) === request) this.requests.delete(key);
      })
      .catch(() => undefined);

    return request;
  }
}
