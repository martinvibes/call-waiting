// Where USSD sessions and finished answers live between requests: this server's memory.

export interface Store {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  /** Set only if the key is missing. True if this call set it. */
  setIfAbsent(key: string, value: unknown, ttlSeconds: number): Promise<boolean>;
}

export class MemoryStore implements Store {
  private data = new Map<string, { json: string; expires: number }>();

  private live(key: string) {
    const entry = this.data.get(key);
    if (entry && Date.now() > entry.expires) {
      this.data.delete(key);
      return undefined;
    }
    return entry;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.live(key);
    return entry ? (JSON.parse(entry.json) as T) : null;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.data.set(key, { json: JSON.stringify(value), expires: Date.now() + ttlSeconds * 1000 });
  }

  async setIfAbsent(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    // Check and set with no await in between, so two callers can't both win.
    if (this.live(key)) return false;
    this.data.set(key, { json: JSON.stringify(value), expires: Date.now() + ttlSeconds * 1000 });
    return true;
  }
}
