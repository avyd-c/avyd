import { Injectable } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import * as fsp from 'fs/promises';
import * as path from 'path';

export type StorageDriver = 'local' | 's3';

export interface StorageConfig {
  driver: StorageDriver;
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
  /** Repo-relative root the local driver resolves under (`./uploads`). */
  localRoot: string;
}

/**
 * Storage config from the environment. `STORAGE_DRIVER=s3` selects MinIO/S3;
 * anything else (including unset) is the local disk. All S3 fields have safe
 * dev defaults matching `docker-compose.dev.yml`; production comes from the
 * root `.env` (see `.env.sample`).
 */
export function resolveStorageConfig(
  env: NodeJS.ProcessEnv = process.env,
): StorageConfig {
  return {
    driver: env.STORAGE_DRIVER === 's3' ? 's3' : 'local',
    endpoint: env.S3_ENDPOINT || 'http://minio:9000',
    region: env.S3_REGION || 'us-east-1',
    bucket: env.S3_BUCKET || 'uploads',
    accessKey: env.S3_ACCESS_KEY || '',
    secretKey: env.S3_SECRET_KEY || '',
    forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false',
    localRoot: './uploads',
  };
}

/**
 * Canonical key for any stored path spelling. Media rows historically record
 * `./uploads/<key>` while new writes record `uploads/<key>`; reads accept a
 * leading `/` too. Stripping all three spellings to `<key>` keeps one object
 * per file on every driver.
 */
export function toStorageKey(pathOrKey: string): string {
  let key = pathOrKey.trim();
  if (key.startsWith('./')) key = key.slice(2);
  if (key.startsWith('/')) key = key.slice(1);
  if (key.startsWith('uploads/')) key = key.slice('uploads/'.length);
  return key;
}

/** Repo-relative public path for a canonical key (`uploads/<key>`). */
export function toStoragePath(key: string): string {
  return `uploads/${toStorageKey(key)}`;
}

/**
 * The single owner of file bytes. The local driver keeps the historical
 * `./uploads` tree (served by `@fastify/static`); the S3 driver talks to
 * MinIO or any S3-compatible endpoint with path-style keys. Callers always
 * pass canonical keys or any recorded path spelling — never absolute paths.
 */
@Injectable()
export class StorageService {
  private readonly config: StorageConfig;
  private readonly s3: S3Client | null;

  constructor() {
    this.config = resolveStorageConfig();
    this.s3 =
      this.config.driver === 's3'
        ? new S3Client({
            endpoint: this.config.endpoint,
            region: this.config.region,
            forcePathStyle: this.config.forcePathStyle,
            credentials:
              this.config.accessKey && this.config.secretKey
                ? {
                    accessKeyId: this.config.accessKey,
                    secretAccessKey: this.config.secretKey,
                  }
                : undefined,
          })
        : null;
  }

  get driver(): StorageDriver {
    return this.config.driver;
  }

  get bucket(): string {
    return this.config.bucket;
  }

  /**
   * Stores bytes at `key` (e.g. `media/<uuid>.jpg`) and returns the public
   * repo-relative path (`uploads/<key>`). Overwrites are safe: keys carry a
   * UUID, so no two uploads share one.
   */
  async save(key: string, buffer: Buffer, mimetype: string): Promise<string> {
    const clean = toStorageKey(key);
    if (!clean || clean.includes('..')) {
      throw new Error(
        `storage.save: refusing unsafe key ${JSON.stringify(key)}`,
      );
    }
    if (this.s3) {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: clean,
          Body: buffer,
          ContentType: mimetype,
        }),
      );
      return toStoragePath(clean);
    }
    const dest = path.resolve(this.config.localRoot, clean);
    const root = path.resolve(this.config.localRoot);
    if (dest !== root && !dest.startsWith(root + path.sep)) {
      throw new Error(`storage.save: key escapes root ${JSON.stringify(key)}`);
    }
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, buffer);
    return toStoragePath(clean);
  }

  /** Deletes by key or any recorded path spelling. Missing objects are a no-op. */
  async delete(pathOrKey: string): Promise<void> {
    const clean = toStorageKey(pathOrKey);
    if (!clean || clean.includes('..')) {
      throw new Error(
        `storage.delete: refusing unsafe key ${JSON.stringify(pathOrKey)}`,
      );
    }
    if (this.s3) {
      try {
        await this.s3.send(
          new DeleteObjectCommand({
            Bucket: this.config.bucket,
            Key: clean,
          }),
        );
      } catch (err) {
        if (
          (err as { $metadata?: { httpStatusCode?: number } })?.$metadata
            ?.httpStatusCode === 404
        )
          return;
        throw err;
      }
      return;
    }
    const dest = path.resolve(this.config.localRoot, clean);
    const root = path.resolve(this.config.localRoot);
    if (dest !== root && !dest.startsWith(root + path.sep)) {
      throw new Error(
        `storage.delete: key escapes root ${JSON.stringify(pathOrKey)}`,
      );
    }
    try {
      await fsp.unlink(dest);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return;
      throw err;
    }
  }

  /** True when the object exists on the active driver. */
  async exists(pathOrKey: string): Promise<boolean> {
    const clean = toStorageKey(pathOrKey);
    if (!clean || clean.includes('..')) return false;
    if (this.s3) {
      try {
        await this.s3.send(
          new HeadObjectCommand({ Bucket: this.config.bucket, Key: clean }),
        );
        return true;
      } catch {
        return false;
      }
    }
    const dest = path.resolve(this.config.localRoot, clean);
    const root = path.resolve(this.config.localRoot);
    if (dest !== root && !dest.startsWith(root + path.sep)) {
      return false;
    }
    try {
      await fsp.access(dest);
      return true;
    } catch {
      return false;
    }
  }

  /** Reads the full object into memory (images only — never large blobs). */
  async read(pathOrKey: string): Promise<Buffer> {
    const clean = toStorageKey(pathOrKey);
    if (!clean || clean.includes('..')) {
      throw new Error(
        `storage.read: refusing unsafe key ${JSON.stringify(pathOrKey)}`,
      );
    }
    if (this.s3) {
      const out = await this.s3.send(
        new GetObjectCommand({ Bucket: this.config.bucket, Key: clean }),
      );
      const body = out.Body as AsyncIterable<Uint8Array> | undefined;
      if (!body) throw new Error(`storage.read: empty body for ${clean}`);
      const chunks: Buffer[] = [];
      for await (const chunk of body) chunks.push(Buffer.from(chunk));
      return Buffer.concat(chunks);
    }
    const dest = path.resolve(this.config.localRoot, clean);
    const root = path.resolve(this.config.localRoot);
    if (dest !== root && !dest.startsWith(root + path.sep)) {
      throw new Error(
        `storage.read: key escapes root ${JSON.stringify(pathOrKey)}`,
      );
    }
    return fsp.readFile(dest);
  }
}
