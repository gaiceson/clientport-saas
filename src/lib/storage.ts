import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { S3Client } from "@aws-sdk/client-s3";

type Env = Record<string, string | undefined>;

/**
 * Where uploaded client files live. The app only talks to this interface:
 * the local disk for a single server, S3-compatible object storage (AWS S3,
 * Cloudflare R2, MinIO) anywhere the filesystem does not persist.
 */
export interface FileStorage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** A checklist item keeps its newest files; an older one is dropped when another arrives. */
export const MAX_UPLOADS_PER_ITEM = 3;
/** Ceilings for one project, so a leaked portal link cannot be used to fill the bucket. */
export const MAX_PROJECT_UPLOADS = 50;
export const MAX_PROJECT_UPLOAD_BYTES = 200 * 1024 * 1024;

export class LocalFileStorage implements FileStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private pathFor(key: string): string {
    const path = resolve(this.root, key);
    // Keys are generated server-side, but refuse anything that would escape the root anyway.
    if (!path.startsWith(this.root + sep)) throw new Error("Invalid storage key");
    return path;
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return await readFile(this.pathFor(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
}

export type S3Config = {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string;
  forcePathStyle: boolean;
};

/** Reads the S3_* variables and names every required one that is missing. */
export function s3ConfigFromEnv(env: Env = process.env): S3Config {
  const required = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`STORAGE_DRIVER=s3 needs ${missing.join(", ")}.`);
  return {
    bucket: env.S3_BUCKET!.trim(),
    region: env.S3_REGION?.trim() || "auto",
    accessKeyId: env.S3_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!.trim(),
    endpoint: env.S3_ENDPOINT?.trim() || undefined,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
  };
}

type S3Sender = Pick<S3Client, "send">;

/**
 * S3-compatible object storage. The SDK is loaded on first use, so deployments
 * on the local driver never pay for it. Pass `client` to substitute a fake in tests.
 */
export class S3FileStorage implements FileStorage {
  private client: S3Sender | undefined;

  constructor(
    private readonly config: S3Config,
    client?: S3Sender,
  ) {
    this.client = client;
  }

  private async sdk() {
    const sdk = await import("@aws-sdk/client-s3");
    this.client ??= new sdk.S3Client({
      region: this.config.region,
      endpoint: this.config.endpoint,
      forcePathStyle: this.config.forcePathStyle,
      credentials: { accessKeyId: this.config.accessKeyId, secretAccessKey: this.config.secretAccessKey },
      // Only send and verify checksums when the operation requires them; several
      // S3-compatible stores reject the optional ones newer SDK versions add by default.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    return { sdk, client: this.client };
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    const { sdk, client } = await this.sdk();
    await client.send(
      new sdk.PutObjectCommand({ Bucket: this.config.bucket, Key: key, Body: data, ContentType: "application/octet-stream" }),
    );
  }

  async get(key: string): Promise<Uint8Array | null> {
    const { sdk, client } = await this.sdk();
    try {
      const result = await client.send(new sdk.GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
      return result.Body ? await result.Body.transformToByteArray() : null;
    } catch (error) {
      const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (name === "NoSuchKey" || name === "NotFound" || $metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  }

  /** S3 answers 204 whether or not the object existed, so deleting a missing key succeeds. */
  async delete(key: string): Promise<void> {
    const { sdk, client } = await this.sdk();
    await client.send(new sdk.DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }
}

export const STORAGE_DRIVERS = ["local", "s3"] as const;
export type StorageDriver = (typeof STORAGE_DRIVERS)[number];

export function resolveStorageDriver(env: Env = process.env): StorageDriver {
  const driver = env.STORAGE_DRIVER?.trim() || "local";
  if ((STORAGE_DRIVERS as readonly string[]).includes(driver)) return driver as StorageDriver;
  throw new Error(`Unknown STORAGE_DRIVER "${driver}". Use one of: ${STORAGE_DRIVERS.join(", ")}.`);
}

const globalForStorage = globalThis as { __clientportS3?: { key: string; storage: S3FileStorage } };

export function getStorage(env: Env = process.env): FileStorage {
  if (resolveStorageDriver(env) === "local") return new LocalFileStorage(env.UPLOAD_DIR ?? "./.data/uploads");
  const config = s3ConfigFromEnv(env);
  // One client per process: it holds the connection pool.
  const key = JSON.stringify(config);
  if (globalForStorage.__clientportS3?.key !== key) globalForStorage.__clientportS3 = { key, storage: new S3FileStorage(config) };
  return globalForStorage.__clientportS3.storage;
}

/** Keeps a client-supplied file name displayable and safe to put in a Content-Disposition header. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").trim();
  return (cleaned || "file").slice(0, 120);
}
