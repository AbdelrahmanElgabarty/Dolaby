import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { IImageStorage, StoredObject } from './IImageStorage';

export interface R2StorageConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBaseUrl: string;
  endpoint?: string;
}

export function r2ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): R2StorageConfig | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET?.trim();
  const publicBaseUrl = env.R2_PUBLIC_BASE_URL?.trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrl) {
    return null;
  }
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    publicBaseUrl,
    endpoint: env.R2_ENDPOINT?.trim() || undefined,
  };
}

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  const readable = body as {
    transformToByteArray?: () => Promise<Uint8Array>;
    [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | Buffer | string>;
  };
  if (typeof readable.transformToByteArray === 'function') {
    return Buffer.from(await readable.transformToByteArray());
  }
  const chunks: Buffer[] = [];
  if (readable[Symbol.asyncIterator]) {
    for await (const chunk of readable as AsyncIterable<Uint8Array | Buffer | string>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
  }
  return Buffer.concat(chunks);
}

export class R2ImageStorage implements IImageStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly baseUrl: string;

  constructor(config: R2StorageConfig, s3Client?: S3Client) {
    this.bucket = config.bucket;
    this.baseUrl = config.publicBaseUrl.replace(/\/+$/, '');
    this.client =
      s3Client ??
      new S3Client({
        region: 'auto',
        endpoint: config.endpoint ?? `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<StoredObject> {
    const cleanKey = key.replace(/^\/+/, '');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: cleanKey,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
    return { key: cleanKey, url: this.urlForKey(cleanKey) };
  }

  async get(key: string): Promise<Buffer | null> {
    const cleanKey = key.replace(/^\/+/, '');
    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: cleanKey,
        })
      );
      if (!result.Body) return null;
      return await bodyToBuffer(result.Body);
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number }; name?: string })?.$metadata
        ?.httpStatusCode;
      const name = (err as { name?: string })?.name;
      if (status === 404 || name === 'NoSuchKey' || name === 'NotFound') {
        return null;
      }
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const cleanKey = key.replace(/^\/+/, '');
    if (!cleanKey) return;
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: cleanKey,
      })
    );
  }

  async deleteMany(keys: string[]): Promise<void> {
    const uniqueKeys = Array.from(
      new Set(keys.map((k) => k.replace(/^\/+/, '')).filter(Boolean))
    );
    if (uniqueKeys.length === 0) return;

    await this.client.send(
      new DeleteObjectsCommand({
        Bucket: this.bucket,
        Delete: {
          Objects: uniqueKeys.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
  }

  urlForKey(key: string): string {
    return `${this.baseUrl}/${key.replace(/^\/+/, '')}`;
  }

  keyFromUrl(url: string): string | null {
    const prefix = `${this.baseUrl}/`;
    if (!url.startsWith(prefix)) return null;
    const key = url.slice(prefix.length).split('?')[0];
    return key ? key : null;
  }
}
