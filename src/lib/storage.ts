import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

/**
 * Where uploaded client files live. The app only talks to this interface, so
 * swapping the local disk for R2 or S3 means adding one implementation here.
 */
export interface FileStorage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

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

export function getStorage(env: Record<string, string | undefined> = process.env): FileStorage {
  const driver = env.STORAGE_DRIVER ?? "local";
  if (driver !== "local") {
    throw new Error(`STORAGE_DRIVER "${driver}" is not implemented. Add a FileStorage implementation in src/lib/storage.ts.`);
  }
  return new LocalFileStorage(env.UPLOAD_DIR ?? "./.data/uploads");
}

/** Keeps a client-supplied file name displayable and safe to put in a Content-Disposition header. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").trim();
  return (cleaned || "file").slice(0, 120);
}
