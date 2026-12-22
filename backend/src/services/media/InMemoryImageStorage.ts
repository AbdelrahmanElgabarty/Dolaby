import { IImageStorage, StoredObject } from './IImageStorage';

interface Entry {
  body: Buffer;
  contentType: string;
}

export class InMemoryImageStorage implements IImageStorage {
  private readonly objects = new Map<string, Entry>();
  private readonly baseUrl: string;

  constructor(publicBaseUrl = 'https://storage.local.test') {
    this.baseUrl = publicBaseUrl.replace(/\/+$/, '');
  }

  async put(key: string, body: Buffer, contentType: string): Promise<StoredObject> {
    const cleanKey = key.replace(/^\/+/, '');
    this.objects.set(cleanKey, { body: Buffer.from(body), contentType });
    return { key: cleanKey, url: this.urlForKey(cleanKey) };
  }

  async get(key: string): Promise<Buffer | null> {
    const cleanKey = key.replace(/^\/+/, '');
    const entry = this.objects.get(cleanKey);
    return entry ? Buffer.from(entry.body) : null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key.replace(/^\/+/, ''));
  }

  async deleteMany(keys: string[]): Promise<void> {
    for (const key of keys) {
      await this.delete(key);
    }
  }

  urlForKey(key: string): string {
    return `${this.baseUrl}/${key.replace(/^\/+/, '')}`;
  }

  keyFromUrl(url: string): string | null {
    const prefix = `${this.baseUrl}/`;
    if (!url.startsWith(prefix)) return null;
    const key = url.slice(prefix.length);
    return key ? key : null;
  }

  // Test helpers
  has(key: string): boolean {
    return this.objects.has(key.replace(/^\/+/, ''));
  }

  keys(): string[] {
    return Array.from(this.objects.keys());
  }

  getContentType(key: string): string | null {
    return this.objects.get(key.replace(/^\/+/, ''))?.contentType ?? null;
  }
}
