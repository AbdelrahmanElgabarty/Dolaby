export interface StoredObject {
  key: string;
  url: string;
}

/**
 * Storage boundary for item media (original, flat-lay, thumbnail).
 * Implementations stay swappable between Cloudflare R2, S3-compatible hosts, and InMemory test fakes.
 */
export interface IImageStorage {
  put(key: string, body: Buffer, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  deleteMany(keys: string[]): Promise<void>;
  urlForKey(key: string): string;
  keyFromUrl(url: string): string | null;
}
